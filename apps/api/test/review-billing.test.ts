// Regression tests for the independent review, finding 5: payment webhooks that survive crashes, retries, duplicates,
// out-of-order delivery and forged events; declines counted once; concurrent charges and refunds stay consistent.
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { resetDb, stock, actors, activeHost } from './helpers.js';
import { registerAdvertiser, hostResponds, payJoinFee, installForAdvertiser } from '../src/dev/scenario.js';
import { handlePaymentWebhook, reprocessWebhooks, requestRefund, retryPayment, runMonthlyBilling } from '../src/domain/billing.js';
import { decideApproval } from '../src/domain/approvals.js';
import { payments } from '../src/providers/payments.js';
import { drainJobs } from '../src/jobs/queue.js';

let sub: { id: string; advertiserId: string };
const send = (evt: unknown, sig?: string) => { const body = typeof evt === 'string' ? evt : JSON.stringify(evt); return handlePaymentWebhook(body, sig ?? payments().signWebhook(body)); };
let n = 0;
async function pendingPayment(amount = 10000) {
  n++;
  return prisma.payment.create({ data: { advertiserId: sub.advertiserId, subscriptionId: sub.id, kind: 'MONTHLY', periodKey: `2030-${String((n % 12) + 1).padStart(2, '0')}-0${(n % 9) + 1}`, amount, idempotencyKey: `monthly:review:${n}`, provider: payments().name, description: 'בדיקה' } });
}

beforeAll(async () => {
  await resetDb();
  await stock('חשמל', 4);
  const a = await actors();
  const h = await activeHost();
  // joins fine, then every later charge is declined (sandbox card FAIL_LATER)
  const token = await registerAdvertiser({ joinCode: h.joinCode, category: 'חשמל', plan: 'BASIC', fullName: 'חשמלאי', businessName: 'חשמל ביקורת', phone: '0500000771' });
  await hostResponds(token, 'APPROVE');
  await payJoinFee(token, '4000000000000341');
  const adv = await prisma.advertiser.findUniqueOrThrow({ where: { phone: '+972500000771' } });
  sub = await installForAdvertiser(adv.id, a.installer, a.admin);
}, 60_000);

describe('webhook intake', () => {
  it('a forged event cannot block the genuine event with the same id', async () => {
    const p = await pendingPayment();
    const evt = { id: 'evt_review_forged', type: 'charge.succeeded', data: { key: p.idempotencyKey, ref: 'sbx_ch_forged' } };
    expect(await send(evt, 'bad-signature')).toEqual({ rejected: true });
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('PENDING');
    expect(await send(evt)).toEqual({ processed: true });
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('SUCCEEDED');
    const rejected = await prisma.webhookEvent.findFirstOrThrow({ where: { eventId: { startsWith: 'rejected:' }, signatureValid: false } });
    expect((rejected.payload as any).claimedId).toBe('evt_review_forged');
  });
  it('malformed JSON is rejected, not a server error', async () => {
    expect(await send('{not json')).toEqual({ rejected: true });
    expect(await send({ type: 'charge.succeeded' })).toEqual({ rejected: true }); // no id
  });
  it('a crash after storing the event and before updating the payment is recovered by the next delivery', async () => {
    const p = await pendingPayment();
    const evt = { id: 'evt_review_crash', type: 'charge.succeeded', data: { key: p.idempotencyKey, ref: 'sbx_ch_crash' } };
    // simulate the crash: the event row exists, processing never finished
    await prisma.webhookEvent.create({ data: { provider: payments().name, eventId: evt.id, type: evt.type, payload: evt as never, signatureValid: true, attempts: 1 } });
    expect(await send(evt)).toEqual({ processed: true });
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('SUCCEEDED');
    expect(await prisma.hostCommission.count({ where: { paymentId: p.id } })).toBe(1);
    expect(await send(evt)).toEqual({ duplicate: true });
  });
  it('an event that arrives before its payment is stored is kept and applied by the scheduled retry', async () => {
    const key = `monthly:review:early`;
    const evt = { id: 'evt_review_early', type: 'charge.succeeded', data: { key, ref: 'sbx_ch_early' } };
    expect(await send(evt)).toEqual({ deferred: true });
    const p = await prisma.payment.create({ data: { advertiserId: sub.advertiserId, subscriptionId: sub.id, kind: 'MONTHLY', periodKey: '2031-01-01', amount: 10000, idempotencyKey: key, provider: payments().name } });
    await prisma.webhookEvent.updateMany({ where: { eventId: evt.id }, data: { receivedAt: new Date(Date.now() - 60_000) } });
    const r = await reprocessWebhooks();
    expect(r.done).toBeGreaterThanOrEqual(1);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('SUCCEEDED');
  });
  it('many simultaneous deliveries of the same success apply it exactly once', async () => {
    const p = await pendingPayment();
    const evt = { id: 'evt_review_burst', type: 'charge.succeeded', data: { key: p.idempotencyKey, ref: 'sbx_ch_burst' } };
    const out = await Promise.all(Array.from({ length: 8 }, () => send(evt).catch((e) => ({ error: String(e) }))));
    expect(out.some((o) => 'processed' in o)).toBe(true);
    expect(await prisma.hostCommission.count({ where: { paymentId: p.id } })).toBe(1);
    expect(await prisma.accountingDocument.count({ where: { paymentId: p.id } })).toBe(1);
    expect(await prisma.paymentAttempt.count({ where: { paymentId: p.id, result: 'SUCCEEDED' } })).toBe(1);
  });
});

describe('declines and ordering', () => {
  it('a decline is counted once even though both the direct result and its webhook report it', async () => {
    const s = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    const before = new Set((await prisma.payment.findMany({ where: { subscriptionId: sub.id }, select: { id: true } })).map((x) => x.id));
    await Promise.all([runMonthlyBilling(s.nextChargeDate!), runMonthlyBilling(s.nextChargeDate!)]); // concurrent runs
    const pays = (await prisma.payment.findMany({ where: { subscriptionId: sub.id, kind: 'MONTHLY' } })).filter((x) => !before.has(x.id));
    expect(pays).toHaveLength(1); // one charge for the period, never two
    await drainJobs(); // delivers the sandbox webhook for the decline
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: pays[0]!.id } });
    expect(p.status).toBe('FAILED');
    expect(p.attempts).toBe(1);
    expect(await prisma.paymentAttempt.count({ where: { paymentId: p.id, result: 'DECLINED' } })).toBe(1);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe('PAST_DUE');
  });
  it('a late decline arriving after the retry succeeded does not undo the payment', async () => {
    const a = await actors();
    const tok = await payments().tokenize({ number: '4242424242424242', expiry: '12/30', cvc: '123' });
    if ('error' in tok) throw new Error(tok.error);
    await prisma.subscription.update({ where: { id: sub.id }, data: { paymentToken: tok.token } });
    const p0 = await prisma.payment.findFirstOrThrow({ where: { subscriptionId: sub.id, status: 'FAILED' } });
    await retryPayment(p0.id, a.admin);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: p0.id } })).status).toBe('SUCCEEDED');
    expect(await send({ id: 'evt_review_late_fail', type: 'charge.failed', data: { key: p0.idempotencyKey, ref: 'sbx_ch_late', reason: 'declined' } })).toEqual({ processed: true });
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: p0.id } });
    expect(p.status).toBe('SUCCEEDED');
    expect(await prisma.hostCommission.count({ where: { paymentId: p.id, kind: 'BASE' } })).toBe(1);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe('ACTIVE');
  });
});

describe('refunds, credits and commissions under concurrency', () => {
  it('two simultaneous refund requests can never exceed the amount collected', async () => {
    const a = await actors();
    const p = await prisma.payment.findFirstOrThrow({ where: { subscriptionId: sub.id, status: 'SUCCEEDED', kind: 'MONTHLY', refundedAmount: 0 }, orderBy: { createdAt: 'asc' } });
    const out = await Promise.allSettled([requestRefund(p.id, 6000, 'בקשה א', 'REFUND', a.finance), requestRefund(p.id, 6000, 'בקשה ב', 'REFUND', a.finance)]);
    expect(out.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    const pendingSum = (await prisma.refund.aggregate({ _sum: { amount: true }, where: { paymentId: p.id, status: 'PENDING_APPROVAL' } }))._sum.amount;
    expect(pendingSum).toBe(6000);
  });
  it('two partial refunds approved at the same time both count; reversals and credit notes match', async () => {
    const a = await actors();
    const p = await pendingPayment();
    await send({ id: 'evt_review_refundable', type: 'charge.succeeded', data: { key: p.idempotencyKey, ref: 'sbx_ch_refundable' } });
    const r1 = await requestRefund(p.id, 3000, 'זיכוי חלקי', 'CREDIT', a.finance);
    const r2 = await requestRefund(p.id, 4000, 'החזר חלקי', 'CREDIT', a.finance);
    const ap = await prisma.approvalRequest.findMany({ where: { type: 'REFUND', entityId: { in: [r1.id, r2.id] } } });
    await Promise.all(ap.map((x) => decideApproval(x.id, a.admin, a.admin.perms, 'APPROVE')));
    const after = await prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.refundedAmount).toBe(7000);
    expect(after.status).toBe('PARTIALLY_REFUNDED');
    const rev = await prisma.hostCommission.findMany({ where: { paymentId: p.id, kind: 'REVERSAL' } });
    expect(rev).toHaveLength(2);
    expect(rev.reduce((s, c) => s + c.amount, 0)).toBe(-2100); // 30% of ₪70
    expect(await prisma.accountingDocument.count({ where: { paymentId: p.id, kind: 'CREDIT_NOTE' } })).toBe(2);
    await expect(requestRefund(p.id, 3001, 'מעבר', 'REFUND', a.finance)).rejects.toThrow();
  });
});
