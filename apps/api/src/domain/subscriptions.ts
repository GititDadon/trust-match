// Subscription lifecycle actions: cancel (request → handled), freeze, reactivate, plan change, host transfer,
// additional host, phone change, discount/benefit (spec p.43, 52, 78–79). No financial policy is invented here:
// cancellation terms, proration and freeze policy are open decisions — actions record and stop/start billing only.
import { prisma } from '../db.js';
import { audit, type Actor } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { normalizePhone } from '../lib/phone.js';
import { transitionCard, transitionRoute, transitionSubscription } from './state.js';
import { notifyRouteChange } from './routing.js';
import { createTask, raiseAlert } from './alerts.js';
import { notify, recipientForAdvertiser } from './notifications.js';
import { assignPlaque, endAssignment, createCollectionTask, scheduleInstallation, createPlaque } from './plaques.js';
import { createCard } from './cards.js';
import { nextBillingDate } from '../lib/calendar.js';

export async function currentSubscription(advertiserId: string) {
  return prisma.subscription.findFirst({
    where: { advertiserId, status: { notIn: ['CANCELLED', 'REJECTED'] } },
    orderBy: { createdAt: 'desc' },
    include: { plan: true, host: true },
  });
}

/** Advertiser asks to cancel: opens a task; never cancels automatically (spec p.43). */
export async function requestCancellation(advertiserId: string, reason: string | undefined, actor: Actor) {
  const s = await currentSubscription(advertiserId);
  if (!s) throw notFound('אין מנוי פעיל');
  if (s.cancelRequestedAt) throw conflict('בקשת ביטול כבר הוגשה');
  await prisma.subscription.update({ where: { id: s.id }, data: { cancelRequestedAt: new Date(), cancelReason: reason ?? null } });
  await createTask({ type: 'CANCELLATION_REQUEST', title: `בקשת ביטול מנוי`, details: reason ?? 'ללא סיבה', entityType: 'Subscription', entityId: s.id });
  await raiseAlert({ type: 'CANCELLATION', severity: 'WARNING', title: `בקשת ביטול מנוי`, entityType: 'Subscription', entityId: s.id, dedupeKey: `cancel-req-${s.id}` });
  await audit(prisma, actor, 'Subscription', s.id, 'subscription.cancel_requested', { reason });
  return { ok: true };
}

/** Final cancellation (authorized staff): stop billing, disable route, collection task, farewell message. */
export async function cancelSubscription(subscriptionId: string, actor: Actor, reason: string) {
  const affected = await prisma.$transaction(async (tx) => {
    const s = await tx.subscription.findUniqueOrThrow({ where: { id: subscriptionId }, include: { assignments: { where: { endedAt: null }, include: { plaque: true } }, advertiser: { include: { card: true } } } });
    await transitionSubscription(tx, s.id, 'CANCELLED', actor, { reason, data: { cancelledAt: new Date(), cancelReason: reason, nextChargeDate: null } });
    // Is there any other live subscription keeping the card alive?
    const others = await tx.subscription.count({ where: { advertiserId: s.advertiserId, id: { not: s.id }, status: { in: ['ACTIVE', 'PAST_DUE'] } } });
    if (s.advertiser.card && !others) await transitionCard(tx, s.advertiser.card.id, 'INACTIVE', actor, 'ביטול מנוי');
    const plaques = [];
    for (const a of s.assignments) {
      const r = await tx.qrRoute.findUniqueOrThrow({ where: { plaqueId: a.plaqueId } });
      if (['ACTIVE', 'ASSIGNED_PENDING'].includes(r.status)) await transitionRoute(tx, a.plaqueId, 'TEMP_DISABLED', actor, 'ביטול מנוי', { disabledReason: 'CANCELLED' });
      plaques.push({ plaqueId: a.plaqueId, hostId: a.hostId, installed: ['INSTALLED', 'SCHEDULED', 'SHIPPED'].includes(a.plaque.physicalStatus) });
    }
    await tx.workTask.updateMany({ where: { type: 'CANCELLATION_REQUEST', entityId: s.id, status: { not: 'DONE' } }, data: { status: 'DONE', closedAt: new Date(), closeNote: 'בוטל' } });
    await notifyRouteChange(tx);
    return { s, plaques };
  });
  for (const p of affected.plaques) {
    if (p.installed) {
      await prisma.$transaction(async (tx) => {
        await endAssignment(tx, p.plaqueId, actor, 'ביטול מנוי');
        const { transitionPhysical } = await import('./state.js');
        const pl = await tx.plaque.findUniqueOrThrow({ where: { id: p.plaqueId } });
        if (pl.physicalStatus === 'INSTALLED') await transitionPhysical(tx, p.plaqueId, 'PENDING_COLLECTION', actor, 'ביטול מנוי');
      });
      await createCollectionTask(p.plaqueId, p.hostId, actor, 'ביטול מנוי');
    } else {
      await prisma.$transaction(async (tx) => {
        await endAssignment(tx, p.plaqueId, actor, 'ביטול מנוי');
        const pl = await tx.plaque.findUniqueOrThrow({ where: { id: p.plaqueId } });
        const { transitionPhysical } = await import('./state.js');
        if (pl.physicalStatus === 'RESERVED') await transitionPhysical(tx, p.plaqueId, 'IN_STOCK', actor, 'ביטול לפני התקנה');
        await tx.installationTask.updateMany({ where: { plaqueId: p.plaqueId, status: { in: ['PLANNED', 'ASSIGNED'] } }, data: { status: 'CANCELLED' } });
      });
    }
  }
  await notify('farewell', await recipientForAdvertiser(affected.s.advertiserId), { name: affected.s.advertiser.fullName }, { dedupeKey: `farewell-${subscriptionId}` });
  await raiseAlert({ type: 'CANCELLATION', severity: 'WARNING', title: `ביטול מנוי – ${affected.s.advertiser.fullName}`, entityType: 'Subscription', entityId: subscriptionId, dedupeKey: `cancel-${subscriptionId}` });
  return { ok: true };
}

export async function freezeSubscription(subscriptionId: string, actor: Actor, reason: string) {
  return prisma.$transaction(async (tx) => {
    const s = await tx.subscription.findUniqueOrThrow({ where: { id: subscriptionId }, include: { assignments: { where: { endedAt: null } } } });
    await transitionSubscription(tx, s.id, 'FROZEN', actor, { reason, data: { frozenAt: new Date(), nextChargeDate: null } });
    for (const a of s.assignments) {
      const r = await tx.qrRoute.findUniqueOrThrow({ where: { plaqueId: a.plaqueId } });
      if (r.status === 'ACTIVE') await transitionRoute(tx, a.plaqueId, 'TEMP_DISABLED', actor, 'הקפאה', { disabledReason: 'FROZEN' });
    }
    await notifyRouteChange(tx);
    return { ok: true };
  });
}

export async function reactivateSubscription(subscriptionId: string, actor: Actor) {
  return prisma.$transaction(async (tx) => {
    const s = await tx.subscription.findUniqueOrThrow({ where: { id: subscriptionId }, include: { assignments: { where: { endedAt: null }, include: { plaque: true } } } });
    if (s.status !== 'FROZEN') throw conflict('המנוי אינו מוקפא');
    const installed = s.activatedAt && s.assignments.some((a) => a.plaque.physicalStatus === 'INSTALLED');
    if (!installed) {
      await transitionSubscription(tx, s.id, 'PENDING_INSTALLATION', actor, { reason: 'חידוש – ממתין להתקנה' });
      return { ok: true };
    }
    await transitionSubscription(tx, s.id, 'ACTIVE', actor, { reason: 'חידוש מנוי', data: { frozenAt: null, nextChargeDate: nextBillingDate(s.billingDay ?? 1, new Date(Date.now() - 86400_000)) } });
    for (const a of s.assignments) {
      const r = await tx.qrRoute.findUniqueOrThrow({ where: { plaqueId: a.plaqueId } });
      if (r.status === 'TEMP_DISABLED' && a.plaque.physicalStatus === 'INSTALLED') await transitionRoute(tx, a.plaqueId, 'ACTIVE', actor, 'חידוש מנוי', { disabledReason: null });
    }
    await notifyRouteChange(tx);
    return { ok: true };
  });
}

/** Plan change: updates capabilities and QR destination; creates/activates or deactivates the card.
 *  Price applied is the target plan's current price unless an explicit (authorized) price is given. Proration: open. */
export async function changePlan(subscriptionId: string, planId: string, actor: Actor, opts: { price?: number; selfService?: boolean } = {}) {
  const res = await prisma.$transaction(async (tx) => {
    const s = await tx.subscription.findUniqueOrThrow({ where: { id: subscriptionId }, include: { plan: true, advertiser: { include: { card: true } } } });
    const plan = await tx.plan.findUniqueOrThrow({ where: { id: planId } });
    if (plan.status !== 'ACTIVE' || plan.monthlyPrice === null) throw conflict('המסלול אינו זמין');
    if (plan.id === s.planId) throw badRequest('זהו המסלול הנוכחי');
    if (opts.selfService && (plan.monthlyPrice ?? 0) < (s.plan.monthlyPrice ?? 0)) throw conflict('שנמוך עצמאי אינו זמין (החלטה פתוחה). פנו לשירות');
    if (['CANCELLED', 'REJECTED'].includes(s.status)) throw conflict('המנוי אינו פעיל');
    const price = opts.price ?? plan.monthlyPrice!;
    await tx.subscription.update({ where: { id: s.id }, data: { planId, priceMonthly: price } });
    const features = (plan.features ?? {}) as Record<string, boolean>;
    if (features.card) {
      if (!s.advertiser.card) {
        await createCard(tx, s.advertiserId, { fullName: s.advertiser.fullName, businessName: s.advertiser.businessName, title: null, description: null, services: [], whatsapp: s.advertiser.whatsapp, phone: s.advertiser.phone, email: s.advertiser.email ?? '', website: '', facebook: '', instagram: '', linkedin: '', address: null, serviceAreas: [], imageKind: 'ICON', imageFileId: null, aiSuggested: [] }, 'CLASSIC', 'ADMIN', actor);
      }
      if (s.status === 'ACTIVE') { const c = await tx.digitalCard.findUniqueOrThrow({ where: { advertiserId: s.advertiserId } }); await transitionCard(tx, c.id, 'ACTIVE', actor, 'שינוי מסלול'); }
    } else if (s.advertiser.card) {
      await transitionCard(tx, s.advertiser.card.id, 'INACTIVE', actor, 'שינוי מסלול');
    }
    await audit(tx, actor, 'Subscription', s.id, 'subscription.plan_change', { before: { plan: s.plan.code, price: s.priceMonthly }, after: { plan: plan.code, price } });
    await tx.subscriptionEvent.create({ data: { subscriptionId: s.id, fromStatus: s.status, toStatus: s.status, reason: `שינוי מסלול ${s.plan.code}→${plan.code}`, actorId: actor.id } });
    await notifyRouteChange(tx);
    return { s, plan };
  });
  await notify('plan_changed', await recipientForAdvertiser(res.s.advertiserId), { name: res.s.advertiser.fullName, plan: res.plan.name });
  return { ok: true };
}

/** Host transfer: close assignment, collection at old host, new assignment & installation at new host; commissions follow the date. */
export async function transferHost(subscriptionId: string, newHostId: string, actor: Actor) {
  const host = await prisma.host.findUnique({ where: { id: newHostId } });
  if (!host || host.status !== 'ACTIVE') throw badRequest('המארח החדש אינו פעיל');
  const s = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId }, include: { assignments: { where: { endedAt: null }, include: { plaque: true } }, advertiser: true } });
  if (s.hostId === newHostId) throw badRequest('זהו המארח הנוכחי');
  const old = s.assignments[0];
  await prisma.$transaction(async (tx) => {
    await tx.subscription.update({ where: { id: s.id }, data: { hostId: newHostId } });
    if (old) {
      await endAssignment(tx, old.plaqueId, actor, 'מעבר מארח');
      const { transitionPhysical } = await import('./state.js');
      if (old.plaque.physicalStatus === 'INSTALLED') await transitionPhysical(tx, old.plaqueId, 'PENDING_COLLECTION', actor, 'מעבר מארח');
    }
    await audit(tx, actor, 'Subscription', s.id, 'subscription.host_transfer', { before: { hostId: s.hostId }, after: { hostId: newHostId } });
  });
  if (old && old.plaque.physicalStatus === 'INSTALLED') await createCollectionTask(old.plaqueId, old.hostId, actor, 'מעבר מארח');
  // New plaque for new host: reuse stock or create
  const stock = await prisma.plaque.findFirst({ where: { kind: 'AD', categoryId: s.advertiser.categoryId, physicalStatus: { in: ['IN_STOCK', 'RECEIVED'] }, assignments: { none: { endedAt: null } }, route: { status: 'UNASSIGNED' } } });
  const plaque = stock ?? (await prisma.$transaction((tx) => createPlaque(tx, { categoryId: s.advertiser.categoryId, physicalStatus: 'IN_PRODUCTION' }, actor)));
  await prisma.$transaction((tx) => assignPlaque(tx, plaque.id, s.advertiserId, newHostId, s.id, actor));
  if (s.status === 'ACTIVE') {
    // active subscription keeps billing; the new plaque activates on installation approval
  }
  if (stock) await scheduleInstallation(plaque.id, newHostId, 'INSTALL', actor, s.id);
  return { ok: true, plaqueCode: plaque.code };
}

/** Advertise at an additional host: separate subscription/assignment/plaque; commercial terms are set explicitly (open #7). */
export async function addHost(advertiserId: string, hostId: string, planId: string, price: number, joinFee: number, actor: Actor) {
  const host = await prisma.host.findUnique({ where: { id: hostId } });
  if (!host || host.status !== 'ACTIVE') throw badRequest('המארח אינו פעיל');
  const sub = await prisma.$transaction(async (tx) => {
    const s = await tx.subscription.create({ data: { advertiserId, hostId, planId, priceMonthly: price, joinFee, status: 'DRAFT', specialTerms: 'פרסום אצל מארח נוסף – תנאים נקבעו ידנית' } });
    await transitionSubscription(tx, s.id, 'PENDING_HOST_APPROVAL', actor, { reason: 'מארח נוסף' });
    await audit(tx, actor, 'Subscription', s.id, 'subscription.additional_host', { after: { hostId, price, joinFee } });
    return s;
  });
  return sub;
}

/** Phone change: requires OTP to the NEW number (verified by caller); immediate destination update + cache flush. */
export async function changePhone(advertiserId: string, newPhone: string, actor: Actor, opts: { whatsappToo: boolean }) {
  const phone = normalizePhone(newPhone);
  if (!phone) throw badRequest('מספר לא תקין');
  const clash = await prisma.advertiser.findUnique({ where: { phone } });
  if (clash && clash.id !== advertiserId) throw conflict('המספר משויך לחשבון אחר');
  return prisma.$transaction(async (tx) => {
    const a = await tx.advertiser.findUniqueOrThrow({ where: { id: advertiserId }, include: { card: true } });
    const data: { phone: string; whatsapp?: string } = { phone };
    if (opts.whatsappToo) data.whatsapp = phone;
    await tx.advertiser.update({ where: { id: advertiserId }, data });
    await tx.user.updateMany({ where: { advertiserId }, data: { phone } });
    if (a.card) {
      const d = a.card.data as Record<string, unknown>;
      const nd = { ...d, phone, ...(opts.whatsappToo ? { whatsapp: phone } : {}) };
      await tx.digitalCard.update({ where: { id: a.card.id }, data: { data: nd as never, version: a.card.version + 1 } });
      await tx.cardVersion.create({ data: { cardId: a.card.id, version: a.card.version + 1, data: nd as never, template: a.card.template, source: 'USER', actorId: actor.id } });
    }
    await audit(tx, actor, 'Advertiser', advertiserId, 'advertiser.phone_change', { before: { phone: a.phone, whatsapp: a.whatsapp }, after: data });
    await notifyRouteChange(tx);
    return { ok: true };
  });
}

/** Discount / benefit: commercial logic is open — recorded as data, applied only through an explicit price change by an authorized user. */
export async function setBenefit(subscriptionId: string, benefit: { description: string; price?: number } | null, actor: Actor) {
  return prisma.$transaction(async (tx) => {
    const s = await tx.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    const data: Record<string, unknown> = { benefit: benefit as never };
    if (benefit?.price !== undefined) data.priceMonthly = benefit.price;
    await tx.subscription.update({ where: { id: subscriptionId }, data });
    await audit(tx, actor, 'Subscription', subscriptionId, 'subscription.benefit', { before: { benefit: s.benefit, price: s.priceMonthly }, after: data });
    return { ok: true };
  });
}

export async function changeBillingDay(subscriptionId: string, day: 1 | 15, actor: Actor) {
  return prisma.$transaction(async (tx) => {
    const s = await tx.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    if (s.status !== 'ACTIVE') throw conflict('ניתן לשנות מחזור רק למנוי פעיל');
    const next = nextBillingDate(day, new Date());
    await tx.subscription.update({ where: { id: subscriptionId }, data: { billingDay: day, nextChargeDate: next } });
    await audit(tx, actor, 'Subscription', subscriptionId, 'subscription.billing_day', { before: { billingDay: s.billingDay }, after: { billingDay: day, next } });
  });
}

export { recipientForAdvertiser };
