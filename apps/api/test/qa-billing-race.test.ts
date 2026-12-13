// QA finding 03: concurrent monthly billing runs, the provider's idempotency and a duplicate decline webhook.
// Expected: one provider charge per key, one decline counted, the same business result for every caller, no exception.
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { resetDb, stock, actors, activeHost } from './helpers.js';
import { registerAdvertiser, hostResponds, payJoinFee, installForAdvertiser } from '../src/dev/scenario.js';
import { chargePayment, handlePaymentWebhook, recoverStuckProcessing, runMonthlyBilling } from '../src/domain/billing.js';
import { payments } from '../src/providers/payments.js';
import { drainJobs } from '../src/jobs/queue.js';

let sub: { id: string; advertiserId: string };
let n = 0;
const newPayment = () => { n++; return prisma.payment.create({ data: { advertiserId: sub.advertiserId, subscriptionId: sub.id, kind: 'MONTHLY', periodKey: `2031-01-${String(n).padStart(2, '0')}`, amount: 9900, idempotencyKey: `monthly:qa03:${n}`, provider: payments().name, description: 'QA 03' } }); };

beforeAll(async () => {
  await resetDb();
  await stock('חשמל', 2);
  const a = await actors();
  const h = await activeHost();
  const token = await registerAdvertiser({ joinCode: h.joinCode, category: 'חשמל', plan: 'BASIC', fullName: 'מרוץ', businessName: 'מרוץ חיובים', phone: '0500000903' });
  await hostResponds(token, 'APPROVE');
  await payJoinFee(token, '4000000000000341'); // joins, then every later charge is declined
  const adv = await prisma.advertiser.findUniqueOrThrow({ where: { phone: '+972500000903' } });
  sub = await installForAdvertiser(adv.id, a.installer, a.admin);
}, 60_000);

describe('QA 03: atomic charge idempotency', () => {
  it('the sandbox provider answers concurrent charges with the same key once, without a unique-constraint error', async () => {
    const tok = (await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).paymentToken!;
    for (let rep = 0; rep < 10; rep++) {
      const key = `qa03-provider-${rep}`;
      const rs = await Promise.all(Array.from({ length: 5 }, () => payments().charge({ token: tok, amount: 100, idempotencyKey: key, description: 'x' })));
      expect(new Set(rs.map((r) => JSON.stringify(r))).size).toBe(1); // every caller gets the same result
      expect(await prisma.sandboxLedger.count({ where: { idempotencyKey: key } })).toBe(1);
    }
  });

  it('10 repetitions: concurrent chargePayment calls send one charge and count one decline', async () => {
    for (let rep = 0; rep < 10; rep++) {
      const p = await newPayment();
      const rs = await Promise.allSettled([chargePayment(p.id), chargePayment(p.id), chargePayment(p.id)]);
      expect(rs.every((r) => r.status === 'fulfilled')).toBe(true);
      await drainJobs(); // the decline webhook arrives too
      const after = await prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
      expect(after.status).toBe('FAILED');
      expect(after.attempts).toBe(1);
      expect(await prisma.paymentAttempt.count({ where: { paymentId: p.id, result: 'DECLINED' } })).toBe(1);
      expect(await prisma.sandboxLedger.count({ where: { idempotencyKey: { startsWith: p.idempotencyKey } } })).toBe(1);
    }
  });

  it('a duplicate decline webhook (same event delivered twice, concurrently) is applied once', async () => {
    const p = await newPayment();
    await chargePayment(p.id);
    const body = JSON.stringify({ id: `evt_qa03_dup_${p.id}`, type: 'charge.failed', data: { key: p.idempotencyKey, ref: 'sbx_ch_dup', reason: 'declined' } });
    const sig = payments().signWebhook(body);
    await Promise.allSettled([handlePaymentWebhook(body, sig), handlePaymentWebhook(body, sig)]);
    await drainJobs();
    const after = await prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.attempts).toBe(1);
    expect(await prisma.paymentAttempt.count({ where: { paymentId: p.id, result: 'DECLINED' } })).toBe(1);
  });

  it('concurrent runMonthlyBilling for the same period: one payment, one charge, both runs succeed', async () => {
    const s = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    await prisma.subscription.update({ where: { id: s.id }, data: { status: 'ACTIVE' } }); // reset after earlier declines
    const before = await prisma.payment.count({ where: { subscriptionId: s.id, kind: 'MONTHLY', idempotencyKey: { startsWith: 'monthly:' + s.id } } });
    const rs = await Promise.allSettled([runMonthlyBilling(s.nextChargeDate!), runMonthlyBilling(s.nextChargeDate!), runMonthlyBilling(s.nextChargeDate!)]);
    expect(rs.every((r) => r.status === 'fulfilled')).toBe(true);
    const pays = await prisma.payment.findMany({ where: { subscriptionId: s.id, kind: 'MONTHLY', idempotencyKey: { startsWith: 'monthly:' + s.id } } });
    expect(pays.length - before).toBe(1);
    await drainJobs();
    const p = pays.at(-1)!;
    expect(await prisma.sandboxLedger.count({ where: { idempotencyKey: { startsWith: p.idempotencyKey } } })).toBe(1);
    expect(await prisma.paymentAttempt.count({ where: { paymentId: p.id, result: 'DECLINED' } })).toBe(1);
  });

  it('a payment stuck in PROCESSING (crash mid-charge) is reconciled with the provider, never charged again', async () => {
    const p = await newPayment();
    const tok = (await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).paymentToken!;
    await payments().charge({ token: tok, amount: p.amount, idempotencyKey: p.idempotencyKey, description: 'x' }); // provider got it
    await prisma.$executeRaw`UPDATE "Payment" SET status='PROCESSING', "updatedAt"=now() - interval '1 hour' WHERE id=${p.id}`;
    expect((await chargePayment(p.id)).status).toBe('PROCESSING'); // not sent again while in flight
    expect(await recoverStuckProcessing()).toBe(1);
    await drainJobs();
    const after = await prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.status).toBe('FAILED');
    expect(await prisma.sandboxLedger.count({ where: { idempotencyKey: { startsWith: p.idempotencyKey } } })).toBe(1);
  });
});
