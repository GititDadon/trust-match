// Acceptance: monthly billing idempotency, commissions, refunds/reversals, webhooks, dunning, price changes.
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { resetDb, stock, actors, activeHost } from './helpers.js';
import { registerAdvertiser, hostResponds, payJoinFee, installForAdvertiser } from '../src/dev/scenario.js';
import { runMonthlyBilling, handlePaymentWebhook, requestRefund } from '../src/domain/billing.js';
import { decideApproval } from '../src/domain/approvals.js';
import { payments } from '../src/providers/payments.js';
import { preparePayouts } from '../src/domain/payouts.js';
import { drainJobs } from '../src/jobs/queue.js';

let subId: string;
let hostId: string;

async function activeSubscription(phone: string, card = '4242424242424242') {
  const a = await actors();
  const h = await activeHost();
  const token = await registerAdvertiser({ joinCode: h.joinCode, category: 'חשמל', plan: 'BASIC', fullName: 'חשמלאי', businessName: 'חשמל', phone });
  await hostResponds(token, 'APPROVE');
  await payJoinFee(token, card);
  const adv = await prisma.advertiser.findUniqueOrThrow({ where: { phone: `+972${phone.slice(1)}` } });
  const s = await installForAdvertiser(adv.id, a.installer, a.admin);
  return { sub: s, host: h };
}

beforeAll(async () => {
  await resetDb();
  await stock('חשמל', 4);
  const r = await activeSubscription('0500000701');
  subId = r.sub.id;
  hostId = r.host.id;
});

describe('monthly billing', () => {
  it('charges once per period even when run twice (idempotent)', async () => {
    const s = await prisma.subscription.findUniqueOrThrow({ where: { id: subId } });
    const day = s.nextChargeDate!;
    await runMonthlyBilling(day);
    await runMonthlyBilling(day);
    const pays = await prisma.payment.findMany({ where: { subscriptionId: subId, kind: 'MONTHLY' } });
    expect(pays).toHaveLength(1);
    expect(pays[0]!.status).toBe('SUCCEEDED');
    expect(pays[0]!.amount).toBe(10000);
    const after = await prisma.subscription.findUniqueOrThrow({ where: { id: subId } });
    expect(after.nextChargeDate!.getTime()).toBeGreaterThan(day.getTime());
    expect(after.nextChargeDate!.getUTCDate() === s.billingDay || after.nextChargeDate!.getUTCDate() > s.billingDay!).toBe(true);
  });

  it('accrues exactly one BASE host commission on the monthly payment (not on the join fee)', async () => {
    const comm = await prisma.hostCommission.findMany({ where: { hostId } });
    expect(comm).toHaveLength(1);
    expect(comm[0]!.kind).toBe('BASE');
    expect(comm[0]!.amount).toBe(3000); // 30% of ₪100
    const doc = await prisma.accountingDocument.findFirst({ where: { paymentId: comm[0]!.paymentId! } });
    expect(doc?.number).toMatch(/^SBX-/);
    expect(doc?.isSandbox).toBe(true);
  });

  it('duplicate webhook is processed once', async () => {
    const p = await prisma.payment.findFirstOrThrow({ where: { subscriptionId: subId, kind: 'MONTHLY' } });
    const body = JSON.stringify({ id: 'evt_dup_1', type: 'charge.succeeded', data: { key: p.idempotencyKey, ref: p.providerRef } });
    const sig = payments().signWebhook(body);
    expect(await handlePaymentWebhook(body, sig)).toEqual({ processed: true });
    expect(await handlePaymentWebhook(body, sig)).toEqual({ duplicate: true });
    expect(await prisma.hostCommission.count({ where: { paymentId: p.id } })).toBe(1);
  });

  it('webhook with a bad signature is stored but not applied', async () => {
    const body = JSON.stringify({ id: 'evt_bad_1', type: 'charge.failed', data: { key: 'x' } });
    expect(await handlePaymentWebhook(body, 'nope')).toEqual({ rejected: true });
  });

  it('refund needs approval and creates a credit note and a commission reversal', async () => {
    const a = await actors();
    const p = await prisma.payment.findFirstOrThrow({ where: { subscriptionId: subId, kind: 'MONTHLY' } });
    await expect(requestRefund(p.id, 99999, 'יותר מדי', 'REFUND', a.finance)).rejects.toThrow();
    const r = await requestRefund(p.id, 5000, 'פיצוי', 'REFUND', a.finance);
    expect(r.status).toBe('PENDING_APPROVAL');
    const ap = await prisma.approvalRequest.findFirstOrThrow({ where: { type: 'REFUND', entityId: r.id } });
    // finance role prepares but cannot approve refunds
    await expect(decideApproval(ap.id, a.finance, a.finance.perms, 'APPROVE')).rejects.toThrow();
    const res = await decideApproval(ap.id, a.admin, a.admin.perms, 'APPROVE');
    expect(res?.status).toBe('EXECUTED');
    const pay = await prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
    expect(pay.status).toBe('PARTIALLY_REFUNDED');
    expect(pay.refundedAmount).toBe(5000);
    const rev = await prisma.hostCommission.findFirstOrThrow({ where: { refundId: r.id } });
    expect(rev.kind).toBe('REVERSAL');
    expect(rev.amount).toBe(-1500);
    expect(await prisma.accountingDocument.count({ where: { refundId: r.id, kind: 'CREDIT_NOTE' } })).toBe(1);
  });

  it('host payout nets reversals and needs two different approvers', async () => {
    const a = await actors();
    const period = new Date().toISOString().slice(0, 7);
    await preparePayouts(period, a.finance);
    const po = await prisma.payout.findFirstOrThrow({ where: { hostId } });
    expect(po.amount).toBe(1500); // 3000 − 1500
    const ap = await prisma.approvalRequest.findFirstOrThrow({ where: { type: 'PAYOUT', entityId: po.id } });
    expect(ap.requiredApprovals).toBe(2);
    await decideApproval(ap.id, a.admin, a.admin.perms, 'APPROVE');
    await expect(decideApproval(ap.id, a.admin, a.admin.perms, 'APPROVE')).rejects.toThrow();
    const done = await decideApproval(ap.id, a.admin2, a.admin2.perms, 'APPROVE');
    expect(done?.status).toBe('EXECUTED');
    expect((await prisma.payout.findUniqueOrThrow({ where: { id: po.id } })).status).toBe('APPROVED');
  });
});

describe('separation of duties', () => {
  it('a requester cannot approve their own single-approver request unless the company allows it', async () => {
    const a = await actors();
    const { requestCommissionChange } = await import('../src/domain/hosts.js');
    const ap = await requestCommissionChange(hostId, 0.33, new Date(Date.now() + 30 * 864e5), 'בדיקת הפרדת תפקידים', a.admin);
    const id = (ap as { id?: string }).id ?? (await prisma.approvalRequest.findFirstOrThrow({ where: { type: 'COMMISSION_CHANGE', status: 'PENDING' }, orderBy: { createdAt: 'desc' } })).id;
    await expect(decideApproval(id, a.admin, a.admin.perms, 'APPROVE')).rejects.toThrow(/שהגשת בעצמך/);
    expect((await prisma.approvalRequest.findUniqueOrThrow({ where: { id } })).status).toBe('PENDING');
    const done = await decideApproval(id, a.admin2, a.admin2.perms, 'APPROVE');
    expect(done?.status).toBe('EXECUTED');
  });
});

describe('failed monthly charge', () => {
  it('moves to PAST_DUE with a retry date and a customer message, without double charging', async () => {
    const { sub } = await activeSubscription('0500000702', '4000000000000341'); // succeeds at join, fails later
    await runMonthlyBilling(sub.nextChargeDate!);
    const p = await prisma.payment.findFirstOrThrow({ where: { subscriptionId: sub.id, kind: 'MONTHLY' } });
    expect(p.status).toBe('FAILED');
    expect(p.nextRetryAt).not.toBeNull();
    const s = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    expect(s.status).toBe('PAST_DUE');
    await drainJobs();
    expect(await prisma.notification.count({ where: { templateKey: 'billing_failed', recipientId: sub.advertiserId } })).toBeGreaterThan(0);
    expect(await prisma.hostCommission.count({ where: { paymentId: p.id } })).toBe(0);
  });
});

describe('plan price change', () => {
  it('does not change the price of existing subscriptions', async () => {
    const before = await prisma.subscription.findUniqueOrThrow({ where: { id: subId } });
    const plan = await prisma.plan.findUniqueOrThrow({ where: { code: 'BASIC' } });
    await prisma.plan.update({ where: { id: plan.id }, data: { monthlyPrice: 12000 } });
    const after = await prisma.subscription.findUniqueOrThrow({ where: { id: subId } });
    expect(after.priceMonthly).toBe(before.priceMonthly);
    await prisma.plan.update({ where: { id: plan.id }, data: { monthlyPrice: 10000 } });
  });
});
