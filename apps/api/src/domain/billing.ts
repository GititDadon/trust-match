import { randomUUID } from 'node:crypto';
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
  if (p.status === 'PROCESSING') return p; // another caller is charging it right now (or recoverStuckProcessing will)
  const token = opts.token ?? p.subscription?.paymentToken;
  if (!token) throw badRequest('אין אמצעי תשלום');
  // If a previous attempt ended UNKNOWN (timeout), query the provider before retrying (spec p.30).
  if (p.status === 'UNKNOWN') {
    const settled = await reconcilePayment(p.id);
    if (settled !== 'NOT_FOUND') return prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
  }
  const providerKey = p.attempts > 0 && p.status === 'FAILED' ? `${p.idempotencyKey}:r${p.attempts}` : p.idempotencyKey;
  // Atomic claim (compare-and-set on the status we read): of two concurrent callers (two billing runs, a run and a
  // manual retry) exactly one sends the charge; the other gets the payment as it stands, never a second charge.
  const claimed = await prisma.payment.updateMany({ where: { id: p.id, status: p.status, attempts: p.attempts }, data: { status: 'PROCESSING' } });
  if (claimed.count === 0) return prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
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
  await applyChargeOutcome(p.id, r.status === 'SUCCEEDED' ? { ok: true, ref: r.ref } : { ok: false, ref: r.ref, reason: r.reason }, SYSTEM, { attempt: attemptOf(providerKey) });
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
      await applyChargeOutcome(p.id, c.status === 'SUCCEEDED' ? { ok: true, ref: c.ref! } : { ok: false, ref: c.ref, reason: c.reason ?? 'declined' }, SYSTEM, { attempt: attemptOf(k) });
      return c.status;
    }
  }
  await prisma.payment.update({ where: { id: p.id }, data: { status: 'FAILED', failureReason: 'החיוב לא נמצא אצל הספק', nextRetryAt: new Date() } });
  return 'NOT_FOUND';
}

/** Single idempotent place where a provider-confirmed outcome changes our state. */
export async function applyChargeOutcome(paymentId: string, outcome: { ok: true; ref: string } | { ok: false; ref?: string; reason: string }, actor: Actor, opts: { attempt?: number } = {}) {
  const after = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SELECT 1 FROM "Payment" WHERE id=$1 FOR UPDATE`, paymentId);
    const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { subscription: { include: { plan: true } }, advertiser: true } });
    if (['SUCCEEDED', 'REFUNDED', 'PARTIALLY_REFUNDED'].includes(p.status)) return { p, changed: false };
    // A failure is applied once per provider attempt: a repeated or late (out-of-order) decline for an attempt that was
    // already counted is ignored, so the direct result + its webhook never count twice. Successes always apply (money moved).
    if (!outcome.ok) {
      if (opts.attempt !== undefined && p.attempts > opts.attempt) return { p, changed: false };
      if (outcome.ref && (await tx.paymentAttempt.findFirst({ where: { paymentId: p.id, providerRef: outcome.ref, result: 'DECLINED' } }))) return { p, changed: false };
    }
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

type WebhookEvt = { id: string; type: string; data: { key: string; paymentId?: string; ref?: string | null; reason?: string | null } };
/** Attempt number encoded in a provider idempotency key: "<key>" = attempt 0, "<key>:rN" = attempt N. */
const attemptOf = (key: string) => Number(/:r(\d+)$/.exec(key)?.[1] ?? 0);

/**
 * Webhook entry point – crash-safe and idempotent:
 *  • the signature is checked and the JSON parsed BEFORE anything is stored under the event id, so a forged or broken
 *    delivery is logged under its own random id and can never block the genuine event with the same id;
 *  • the event row is a record, not a lock: a delivery whose earlier processing failed or crashed is processed again
 *    (only a row with processedAt counts as a duplicate);
 *  • the effect itself (applyChargeOutcome) is idempotent under a payment row lock and ignores stale / out-of-order
 *    outcomes, so concurrent or repeated deliveries cannot double-apply;
 *  • an event for a payment we have not stored yet is kept and re-processed by the scheduler (reprocessWebhooks).
 */
export async function handlePaymentWebhook(rawBody: string, signature: string | undefined) {
  const provider = payments().name;
  const valid = payments().verifyWebhook(rawBody, signature);
  let evt: WebhookEvt | null = null;
  try { evt = JSON.parse(rawBody) as WebhookEvt; } catch { evt = null; }
  const wellFormed = !!evt && typeof evt.id === 'string' && evt.id.length > 0 && evt.id.length <= 200 && typeof evt.type === 'string' && typeof evt.data?.key === 'string';
  if (!valid || !wellFormed) {
    await prisma.webhookEvent.create({
      data: { provider, eventId: `rejected:${randomUUID()}`, type: String(evt?.type ?? 'unknown').slice(0, 80), payload: { claimedId: typeof evt?.id === 'string' ? evt.id.slice(0, 200) : null, body: rawBody.slice(0, 2000) } as never, signatureValid: valid, error: valid ? 'malformed event' : 'invalid signature', processedAt: new Date() },
    });
    return { rejected: true as const };
  }
  const row = await prisma.webhookEvent.upsert({
    where: { provider_eventId: { provider, eventId: evt!.id } },
    create: { provider, eventId: evt!.id, type: evt!.type, payload: evt as never, signatureValid: true },
    update: {},
  });
  if (row.processedAt) return { duplicate: true as const };
  return processWebhookRow(row.id);
}

export async function processWebhookRow(id: string): Promise<{ processed: true } | { duplicate: true } | { deferred: true }> {
  const row = await prisma.webhookEvent.findUniqueOrThrow({ where: { id } });
  if (row.processedAt) return { duplicate: true };
  await prisma.webhookEvent.update({ where: { id }, data: { attempts: { increment: 1 }, lastAttemptAt: new Date() } });
  try {
    const evt = row.payload as unknown as WebhookEvt;
    const p = await prisma.payment.findUnique({ where: { idempotencyKey: evt.data.key.replace(/:r\d+$/, '') } });
    if (evt.type === 'payment_method.expiring') {
      // Spec slide 78: a card that is about to expire (when the provider reports it) → reminder with an update link.
      const s = await prisma.subscription.findFirst({ where: { paymentToken: evt.data.key, status: { in: ['ACTIVE', 'PAST_DUE', 'PENDING_INSTALLATION'] } }, include: { advertiser: true } });
      if (s) await notify('card_expiring', await recipientForAdvertiser(s.advertiserId), { name: s.advertiser.fullName, link: paymentUpdateLink(s.id), body: `שלום ${s.advertiser.fullName}, אמצעי התשלום שלך עומד לפוג. לעדכון מאובטח: ${paymentUpdateLink(s.id)}` }, { dedupeKey: `card-expiring-${s.id}-${new Date().toISOString().slice(0, 7)}` });
      await prisma.webhookEvent.updateMany({ where: { id, processedAt: null }, data: { processedAt: new Date(), error: s ? null : 'no subscription for this payment method' } });
      return { processed: true };
    }
    if (evt.type === 'charge.succeeded' || evt.type === 'charge.failed') {
      if (!p) {
        await prisma.webhookEvent.update({ where: { id }, data: { error: 'payment not found yet – will retry' } });
        return { deferred: true };
      }
      await applyChargeOutcome(p.id, evt.type === 'charge.succeeded' ? { ok: true, ref: evt.data.ref ?? '' } : { ok: false, ref: evt.data.ref ?? undefined, reason: evt.data.reason ?? 'declined' }, { type: 'SYSTEM', label: 'webhook' }, { attempt: attemptOf(evt.data.key) });
    }
    await prisma.webhookEvent.updateMany({ where: { id, processedAt: null }, data: { processedAt: new Date(), error: evt.type.startsWith('charge.') ? null : `ignored type ${evt.type}` } });
    return { processed: true };
  } catch (e) {
    await prisma.webhookEvent.update({ where: { id }, data: { error: String((e as Error)?.message ?? e).slice(0, 500) } }).catch(() => undefined);
    throw e; // the provider gets a 5xx and retries; the scheduler also retries
  }
}

/** Scheduler: re-process stored, valid events that were not completed (crash, DB error, payment not yet stored). */
export async function reprocessWebhooks(maxAttempts = 12) {
  const rows = await prisma.webhookEvent.findMany({ where: { processedAt: null, signatureValid: true, attempts: { lt: maxAttempts }, receivedAt: { lt: new Date(Date.now() - 30_000) } }, orderBy: { receivedAt: 'asc' }, take: 200, select: { id: true } });
  let done = 0;
  for (const r of rows) {
    const out = await processWebhookRow(r.id).catch(() => null);
    if (out && 'processed' in out) done++;
  }
  const stuck = await prisma.webhookEvent.count({ where: { processedAt: null, signatureValid: true, attempts: { gte: maxAttempts } } });
  if (stuck) await raiseAlert({ type: 'BILLING_FAILURE', severity: 'WARNING', title: `${stuck} אירועי סליקה לא עובדו אחרי ${maxAttempts} ניסיונות`, dedupeKey: `webhooks-stuck-${new Date().toISOString().slice(0, 10)}` });
  return { retried: rows.length, done, stuck };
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

/**
 * A payment left PROCESSING (the process died between sending the charge and storing its result) is never charged
 * again blindly: it becomes UNKNOWN and is reconciled with the provider by its idempotency key (spec p.30).
 */
export async function recoverStuckProcessing(now = new Date(), olderThanMs = 10 * 60_000) {
  const stuck = await prisma.payment.findMany({ where: { status: 'PROCESSING', updatedAt: { lt: new Date(now.getTime() - olderThanMs) } }, select: { id: true, attempts: true } });
  for (const p of stuck) {
    const moved = await prisma.payment.updateMany({ where: { id: p.id, status: 'PROCESSING' }, data: { status: 'UNKNOWN' } });
    if (moved.count) await enqueue('payment.reconcile', { paymentId: p.id }, { dedupeKey: `reconcile-stuck-${p.id}-${p.attempts}` });
  }
  return stuck.length;
}

export async function runDunningRetries(now = new Date()) {
  await recoverStuckProcessing(now);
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
  if (!Number.isInteger(amount) || amount <= 0) throw badRequest('סכום לא תקין');
  // Serialized per payment: two simultaneous requests can never together exceed what was collected.
  const r = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SELECT 1 FROM "Payment" WHERE id=$1 FOR UPDATE`, paymentId);
    const p = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!p) throw notFound();
    if (!['SUCCEEDED', 'PARTIALLY_REFUNDED'].includes(p.status)) throw conflict('ניתן להחזיר רק חיוב שנגבה');
    const pending = await tx.refund.aggregate({ _sum: { amount: true }, where: { paymentId, status: { in: ['PENDING_APPROVAL', 'APPROVED'] } } });
    if (amount + p.refundedAmount + (pending._sum.amount ?? 0) > p.amount) throw badRequest('סכום ההחזר חורג מהסכום שנגבה');
    return tx.refund.create({ data: { paymentId, amount, reason, kind, requestedById: actor.id } });
  });
  const required = (await getSetting('billing.refundApprovals')) as number;
  await requestApproval(prisma, { type: 'REFUND', title: `${kind === 'REFUND' ? 'החזר כספי' : 'זיכוי'} ₪${amount / 100}`, entityType: 'Refund', entityId: r.id, payload: { refundId: r.id }, requiredApprovals: required, requestedById: actor.id });
  await audit(prisma, actor, 'Refund', r.id, 'refund.requested', { after: { amount, reason, kind } });
  return r;
}

registerApprovalExecutor('REFUND', async (tx, payload: { refundId: string }, actor) => {
  const r0 = await tx.refund.findUniqueOrThrow({ where: { id: payload.refundId } });
  await tx.$executeRawUnsafe(`SELECT 1 FROM "Payment" WHERE id=$1 FOR UPDATE`, r0.paymentId); // concurrent approvals see each other's totals
  await tx.$executeRawUnsafe(`SELECT 1 FROM "Refund" WHERE id=$1 FOR UPDATE`, r0.id);
  const r = await tx.refund.findUniqueOrThrow({ where: { id: payload.refundId }, include: { payment: { include: { advertiser: true, commissions: true } } } });
  if (r.status !== 'PENDING_APPROVAL') throw conflict('ההחזר כבר טופל');
  if (r.payment.refundedAmount + r.amount > r.payment.amount) throw conflict('סכום ההחזר חורג מהסכום שנגבה');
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
