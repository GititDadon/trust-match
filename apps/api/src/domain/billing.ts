// Billing: join fee, monthly charging on 1st/15th, dunning, webhooks, refunds & commission reversals (spec p.58–60, p.73).
// Invariants: idempotency key per (subscription, kind, period); payment state only from the provider (sync server-to-server
// response, verified webhook or status query) — never from the frontend; one BASE commission per payment.
import dayjs from 'dayjs';
import { prisma, type Tx } from '../db.js';
import { payments } from '../providers/payments.js';
import { issueDocument } from '../providers/documents.js';
import { audit, SYSTEM, type Actor } from '../lib/audit.js';
import { getSetting } from '../lib/settings.js';
import { commissionOf } from '../lib/money.js';
import { isoDate, monthKey, nextBillingDate, toDateOnly, adjustForCalendar } from '../lib/calendar.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { enqueue, registerJob } from '../jobs/queue.js';
import { notify, recipientForAdvertiser } from './notifications.js';
import { raiseAlert } from './alerts.js';
import { requestApproval, registerApprovalExecutor } from './approvals.js';
import { transitionRoute, transitionSubscription } from './state.js';
import { notifyRouteChange } from './routing.js';
import { signPayload } from '../lib/crypto.js';
import { config } from '../config.js';

// ───────── commission rate & base ─────────
export async function rateFor(db: Tx | typeof prisma, hostId: string, planRate: number, at: Date): Promise<number> {
  const term = await db.hostCommissionTerm.findFirst({ where: { hostId, effectiveFrom: { lte: at } }, orderBy: { effectiveFrom: 'desc' } });
  return term ? Number(term.rate) : planRate;
}

async function commissionBase(amount: number) {
  const base = (await getSetting('billing.commissionBase')) as string;
  const vatMode = (await getSetting('billing.vatMode')) as string;
  const vatRate = (await getSetting('billing.vatRate')) as number;
  if (base === 'NET_OF_VAT' && vatMode === 'INCLUDED') return Math.round(amount / (1 + vatRate));
  return amount; // GROSS or UNDECIDED: amount actually collected (documented in OPEN_DECISIONS)
}

// ───────── charging ─────────
export async function chargePayment(paymentId: string, opts: { token?: string } = {}) {
  const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { subscription: true } });
  if (['SUCCEEDED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'CANCELLED'].includes(p.status)) return p;
  const token = opts.token ?? p.subscription?.paymentToken;
  if (!token) throw badRequest('אין אמצעי תשלום');
  // If a previous attempt ended UNKNOWN (timeout), query the provider before retrying (spec p.30).
  if (p.status === 'UNKNOWN') {
    const settled = await reconcilePayment(p.id);
    if (settled !== 'NOT_FOUND') return prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
  }
  const providerKey = p.attempts > 0 && p.status === 'FAILED' ? `${p.idempotencyKey}:r${p.attempts}` : p.idempotencyKey;
  await prisma.payment.update({ where: { id: p.id }, data: { status: 'PROCESSING' } });
  const r = await payments().charge({ token, amount: p.amount, idempotencyKey: providerKey, description: p.description ?? p.kind });
  if (r.status === 'UNAVAILABLE') {
    // provider down: postpone without counting an attempt (spec p.60)
    await prisma.paymentAttempt.create({ data: { paymentId: p.id, result: 'PROVIDER_UNAVAILABLE', counted: false, error: r.reason } });
    return prisma.payment.update({ where: { id: p.id }, data: { status: p.status === 'PENDING' || p.status === 'PROCESSING' ? 'PENDING' : p.status, nextRetryAt: new Date(Date.now() + 30 * 60_000) } });
  }
  if (r.status === 'TIMEOUT') {
    await prisma.paymentAttempt.create({ data: { paymentId: p.id, result: 'TIMEOUT', counted: false } });
    await prisma.payment.update({ where: { id: p.id }, data: { status: 'UNKNOWN', providerRef: null } });
    await enqueue('payment.reconcile', { paymentId: p.id, key: providerKey }, { runAt: new Date(Date.now() + 5_000), dedupeKey: `reconcile-${p.id}-${p.attempts}` });
    return prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
  }
  await applyChargeOutcome(p.id, r.status === 'SUCCEEDED' ? { ok: true, ref: r.ref } : { ok: false, ref: r.ref, reason: r.reason }, SYSTEM);
  // provider also notifies by signed webhook (sandbox: delivered by the job queue)
  await enqueue('sandbox.webhook', { type: r.status === 'SUCCEEDED' ? 'charge.succeeded' : 'charge.failed', key: providerKey, paymentId: p.id, ref: r.ref ?? null, reason: r.status === 'DECLINED' ? r.reason : null });
  return prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
}

export async function reconcilePayment(paymentId: string): Promise<'SUCCEEDED' | 'DECLINED' | 'NOT_FOUND'> {
  const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  const keys = [p.idempotencyKey, ...Array.from({ length: p.attempts + 1 }, (_, i) => `${p.idempotencyKey}:r${i}`)];
  for (const k of keys.reverse()) {
    const c = await payments().getCharge(k);
    if (c.status !== 'NOT_FOUND') {
      await applyChargeOutcome(p.id, c.status === 'SUCCEEDED' ? { ok: true, ref: c.ref! } : { ok: false, ref: c.ref, reason: c.reason ?? 'declined' }, SYSTEM);
      return c.status;
    }
  }
  await prisma.payment.update({ where: { id: p.id }, data: { status: 'FAILED', failureReason: 'החיוב לא נמצא אצל הספק', nextRetryAt: new Date() } });
  return 'NOT_FOUND';
}

/** Single idempotent place where a provider-confirmed outcome changes our state. */
export async function applyChargeOutcome(paymentId: string, outcome: { ok: true; ref: string } | { ok: false; ref?: string; reason: string }, actor: Actor) {
  const after = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SELECT 1 FROM "Payment" WHERE id=$1 FOR UPDATE`, paymentId);
    const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { subscription: { include: { plan: true } }, advertiser: true } });
    if (['SUCCEEDED', 'REFUNDED', 'PARTIALLY_REFUNDED'].includes(p.status)) return { p, changed: false };
    if (outcome.ok) {
      const u = await tx.payment.update({ where: { id: p.id }, data: { status: 'SUCCEEDED', providerRef: outcome.ref, settledAt: new Date(), attempts: { increment: 1 }, failureReason: null, nextRetryAt: null } });
      await tx.paymentAttempt.create({ data: { paymentId: p.id, result: 'SUCCEEDED', providerRef: outcome.ref } });
      await issueDocument(tx, { kind: p.kind === 'JOIN_FEE' ? 'RECEIPT' : 'INVOICE_RECEIPT', paymentId: p.id, amount: p.amount, customerName: p.advertiser.fullName, businessName: p.advertiser.businessName, description: p.description ?? p.kind });
      if (p.kind === 'MONTHLY' && p.subscription) {
        // Commission only on actually-collected MONTHLY payments; never on join fee or failed charges.
        const assignment = await tx.plaqueAssignment.findFirst({ where: { subscriptionId: p.subscriptionId!, startedAt: { lte: new Date() } }, orderBy: { startedAt: 'desc' } });
        const hostId = assignment?.hostId ?? p.subscription.hostId;
        if (hostId) {
          const rate = await rateFor(tx, hostId, Number(p.subscription.plan.hostShareRate), new Date());
          const base = await commissionBase(p.amount);
          await tx.hostCommission.create({ data: { hostId, paymentId: p.id, kind: 'BASE', baseAmount: base, rate, amount: commissionOf(base, rate), periodMonth: monthKey(new Date()) } });
        }
        const s = p.subscription;
        const next = nextBillingDate(s.billingDay ?? 1, dayjs.utc(p.periodKey).toDate());
        await tx.subscription.update({ where: { id: s.id }, data: { nextChargeDate: next } });
        if (s.status === 'PAST_DUE') {
          await transitionSubscription(tx, s.id, 'ACTIVE', actor, { reason: 'חוב הוסדר' });
          const r = await tx.qrRoute.findMany({ where: { status: 'TEMP_DISABLED', plaque: { assignments: { some: { subscriptionId: s.id, endedAt: null } } } } });
          for (const rt of r) await transitionRoute(tx, rt.plaqueId, 'ACTIVE', actor, 'חוב הוסדר', { disabledReason: null });
          await notifyRouteChange(tx);
        }
      }
      await audit(tx, actor, 'Payment', p.id, 'payment.succeeded', { after: { amount: p.amount, kind: p.kind, ref: outcome.ref } });
      return { p: u, changed: true };
    }
    const dunning = (await getSetting('billing.dunning')) as unknown as { maxAttempts: number; retryAfterDays: number[]; disableRouteOnDebt: boolean };
    const attempts = p.attempts + 1;
    const retryDays = dunning.retryAfterDays[attempts - 1];
    const u = await tx.payment.update({
      where: { id: p.id },
      data: {
        status: 'FAILED',
        providerRef: outcome.ref ?? p.providerRef,
        failureReason: outcome.reason,
        attempts,
        nextRetryAt: p.kind === 'MONTHLY' && attempts < dunning.maxAttempts && retryDays ? new Date(Date.now() + retryDays * 86400_000) : null,
      },
    });
    await tx.paymentAttempt.create({ data: { paymentId: p.id, result: 'DECLINED', providerRef: outcome.ref, error: outcome.reason } });
    if (p.kind === 'MONTHLY' && p.subscription && p.subscription.status === 'ACTIVE') {
      await transitionSubscription(tx, p.subscription.id, 'PAST_DUE', actor, { reason: outcome.reason });
      if (dunning.disableRouteOnDebt) {
        const r = await tx.qrRoute.findMany({ where: { status: 'ACTIVE', plaque: { assignments: { some: { subscriptionId: p.subscription.id, endedAt: null } } } } });
        for (const rt of r) await transitionRoute(tx, rt.plaqueId, 'TEMP_DISABLED', actor, 'חוב', { disabledReason: 'DEBT' });
        await notifyRouteChange(tx);
      }
    }
    await audit(tx, actor, 'Payment', p.id, 'payment.failed', { after: { reason: outcome.reason, attempts } });
    return { p: u, changed: true };
  });
  if (!after.changed) return after.p;
  const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { advertiser: true } });
  if (p.status === 'SUCCEEDED' && p.kind === 'JOIN_FEE') {
    await enqueue('join.fulfil', { paymentId: p.id }, { dedupeKey: `join-fulfil-${p.id}` });
  }
  if (p.status === 'FAILED' && p.kind === 'MONTHLY') {
    await raiseAlert({ type: 'BILLING_FAILURE', severity: 'WARNING', title: `כשל גבייה – ${p.advertiser.fullName}`, entityType: 'Payment', entityId: p.id, dedupeKey: `billing-fail-${p.id}-${p.attempts}` });
    await notify('billing_failed', await recipientForAdvertiser(p.advertiserId), { name: p.advertiser.fullName, amount: (p.amount / 100).toFixed(0), link: paymentUpdateLink(p.subscriptionId!) }, { dedupeKey: `billing-fail-msg-${p.id}-${p.attempts}` });
  }
  return p;
}

export function paymentUpdateLink(subscriptionId: string) {
  return `${config.publicBaseUrl}/pay/update/${signPayload({ s: subscriptionId }, 7 * 86400)}`;
}

/** Webhook entry point: verify signature, store event_id once, process once. */
export async function handlePaymentWebhook(rawBody: string, signature: string | undefined) {
  const valid = payments().verifyWebhook(rawBody, signature);
  const evt = JSON.parse(rawBody) as { id: string; type: string; data: { key: string; paymentId?: string; ref?: string; reason?: string } };
  let row;
  try {
    row = await prisma.webhookEvent.create({ data: { provider: payments().name, eventId: evt.id, type: evt.type, payload: evt as never, signatureValid: valid } });
  } catch (e: any) {
    if (e?.code === 'P2002') return { duplicate: true };
    throw e;
  }
  if (!valid) {
    await prisma.webhookEvent.update({ where: { id: row.id }, data: { error: 'invalid signature' } });
    return { rejected: true };
  }
  const key = evt.data.key.replace(/:r\d+$/, '');
  const p = await prisma.payment.findUnique({ where: { idempotencyKey: key } });
  if (p && (evt.type === 'charge.succeeded' || evt.type === 'charge.failed')) {
    await applyChargeOutcome(p.id, evt.type === 'charge.succeeded' ? { ok: true, ref: evt.data.ref! } : { ok: false, ref: evt.data.ref, reason: evt.data.reason ?? 'declined' }, { type: 'SYSTEM', label: 'webhook' });
  }
  await prisma.webhookEvent.update({ where: { id: row.id }, data: { processedAt: new Date() } });
  return { processed: true };
}

registerJob('sandbox.webhook', async (d: { type: string; key: string; ref: string | null; reason: string | null }) => {
  const body = JSON.stringify({ id: `sbx_evt_${d.key}_${d.type}`, type: d.type, data: { key: d.key, ref: d.ref, reason: d.reason } });
  await handlePaymentWebhook(body, payments().signWebhook(body));
});

registerJob('payment.reconcile', async (d: { paymentId: string }) => {
  const p = await prisma.payment.findUnique({ where: { id: d.paymentId } });
  if (p?.status === 'UNKNOWN') await reconcilePayment(d.paymentId);
});

// ───────── monthly billing (1st/15th) ─────────
export async function runMonthlyBilling(today = new Date()) {
  const d = toDateOnly(today);
  const due = await prisma.subscription.findMany({ where: { status: { in: ['ACTIVE'] }, nextChargeDate: { lte: d } }, include: { advertiser: true, plan: true } });
  let charged = 0;
  for (const s of due) {
    const period = isoDate(s.nextChargeDate!);
    const key = `monthly:${s.id}:${period}`;
    let p = await prisma.payment.findUnique({ where: { idempotencyKey: key } });
    if (!p) {
      try {
        p = await prisma.payment.create({
          data: {
            advertiserId: s.advertiserId, subscriptionId: s.id, kind: 'MONTHLY', periodKey: period, amount: s.priceMonthly,
            idempotencyKey: key, provider: payments().name, description: `מנוי ${s.plan.name} – ${period}`,
          },
        });
      } catch (e: any) {
        if (e?.code === 'P2002') continue; // already created by a concurrent run
        throw e;
      }
    }
    if (p.status === 'PENDING') {
      await chargePayment(p.id);
      charged++;
    }
  }
  return charged;
}

export async function runDunningRetries(now = new Date()) {
  const dunning = (await getSetting('billing.dunning')) as { maxAttempts: number };
  const due = await prisma.payment.findMany({ where: { kind: 'MONTHLY', status: { in: ['FAILED', 'PENDING'] }, nextRetryAt: { lte: now }, attempts: { lt: dunning.maxAttempts } } });
  for (const p of due) await chargePayment(p.id).catch(() => undefined);
  return due.length;
}

/** Manual retry from admin / "update payment method" link. */
export async function retryPayment(paymentId: string, actor: Actor) {
  const p = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!p) throw notFound();
  if (!['FAILED', 'PENDING', 'UNKNOWN'].includes(p.status)) throw conflict('לא ניתן לנסות שוב חיוב במצב זה');
  await audit(prisma, actor, 'Payment', p.id, 'payment.retry');
  return chargePayment(p.id);
}

/** One-time charge (admin, spec p.58). */
export async function oneTimeCharge(subscriptionId: string, amount: number, description: string, actor: Actor) {
  const s = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
  if (!s.paymentToken) throw badRequest('למנוי אין אמצעי תשלום');
  const ref = `${Date.now()}`;
  const p = await prisma.payment.create({
    data: { advertiserId: s.advertiserId, subscriptionId: s.id, kind: 'ONE_TIME', periodKey: ref, amount, idempotencyKey: `onetime:${s.id}:${ref}`, provider: payments().name, description, createdById: actor.id },
  });
  await audit(prisma, actor, 'Payment', p.id, 'payment.one_time', { after: { amount, description } });
  return chargePayment(p.id);
}

// ───────── refunds / credits (human approval) ─────────
export async function requestRefund(paymentId: string, amount: number, reason: string, kind: 'REFUND' | 'CREDIT', actor: Actor) {
  const p = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!p) throw notFound();
  if (!['SUCCEEDED', 'PARTIALLY_REFUNDED'].includes(p.status)) throw conflict('ניתן להחזיר רק חיוב שנגבה');
  const pending = await prisma.refund.aggregate({ _sum: { amount: true }, where: { paymentId, status: { in: ['PENDING_APPROVAL', 'APPROVED'] } } });
  if (amount <= 0 || amount + p.refundedAmount + (pending._sum.amount ?? 0) > p.amount) throw badRequest('סכום ההחזר חורג מהסכום שנגבה');
  const r = await prisma.refund.create({ data: { paymentId, amount, reason, kind, requestedById: actor.id } });
  const required = (await getSetting('billing.refundApprovals')) as number;
  await requestApproval(prisma, { type: 'REFUND', title: `${kind === 'REFUND' ? 'החזר כספי' : 'זיכוי'} ₪${amount / 100}`, entityType: 'Refund', entityId: r.id, payload: { refundId: r.id }, requiredApprovals: required, requestedById: actor.id });
  await audit(prisma, actor, 'Refund', r.id, 'refund.requested', { after: { amount, reason, kind } });
  return r;
}

registerApprovalExecutor('REFUND', async (tx, payload: { refundId: string }, actor) => {
  const r = await tx.refund.findUniqueOrThrow({ where: { id: payload.refundId }, include: { payment: { include: { advertiser: true, commissions: true } } } });
  if (r.status !== 'PENDING_APPROVAL') throw conflict('ההחזר כבר טופל');
  let providerRef: string | undefined;
  if (r.kind === 'REFUND') {
    const res = await payments().refund({ ref: r.payment.providerRef!, amount: r.amount, idempotencyKey: `refund:${r.id}` });
    if (!res.ok) throw new Error(res.error ?? 'refund failed');
    providerRef = res.ref;
  }
  await tx.refund.update({ where: { id: r.id }, data: { status: 'EXECUTED', approvedById: actor.id, providerRef, executedAt: new Date() } });
  const refunded = r.payment.refundedAmount + r.amount;
  await tx.payment.update({ where: { id: r.paymentId }, data: { refundedAmount: refunded, status: refunded >= r.payment.amount ? 'REFUNDED' : 'PARTIALLY_REFUNDED' } });
  await issueDocument(tx, { kind: 'CREDIT_NOTE', refundId: r.id, paymentId: r.paymentId, amount: r.amount, customerName: r.payment.advertiser.fullName, description: `זיכוי: ${r.reason}` });
  // Commission reversal (offset). If the base was already paid out, it nets against the next payout.
  const base = r.payment.commissions.find((c) => c.kind === 'BASE');
  if (base) {
    await tx.hostCommission.create({
      data: { hostId: base.hostId, paymentId: r.paymentId, refundId: r.id, kind: 'REVERSAL', baseAmount: -r.amount, rate: base.rate, amount: -commissionOf(r.amount, base.rate.toString()), periodMonth: monthKey(new Date()) },
    });
  }
  await audit(tx, actor, 'Refund', r.id, 'refund.executed', { after: { amount: r.amount, providerRef } });
});
registerApprovalExecutor('REFUND:reject', async (tx, payload: { refundId: string }) => {
  await tx.refund.update({ where: { id: payload.refundId }, data: { status: 'REJECTED' } });
});

/** Called by the scheduler on billing anchors; also computes first charge date at activation. */
export async function firstChargeDate(activation: Date) {
  return adjustForCalendar(toDateOnly(activation));
}
