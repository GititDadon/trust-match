// Explicit state machines (spec p.69). Every transition goes through one server function with a legality check,
// audit, history row and automation hooks — e.g. a subscription can only become ACTIVE from an approved installation.
import type { PhysicalStatus, RouteStatus, SubscriptionStatus } from '@prisma/client';
import type { Tx } from '../db.js';
import { audit, type Actor } from '../lib/audit.js';
import { conflict } from '../lib/errors.js';

export const SUBSCRIPTION_TRANSITIONS: Record<SubscriptionStatus, SubscriptionStatus[]> = {
  DRAFT: ['PENDING_HOST_APPROVAL', 'CANCELLED'],
  PENDING_HOST_APPROVAL: ['PENDING_JOIN_PAYMENT', 'REJECTED', 'CANCELLED'],
  PENDING_JOIN_PAYMENT: ['PENDING_INSTALLATION', 'CANCELLED'],
  PENDING_INSTALLATION: ['ACTIVE', 'FROZEN', 'CANCELLED'],
  ACTIVE: ['PAST_DUE', 'FROZEN', 'CANCELLED'],
  PAST_DUE: ['ACTIVE', 'FROZEN', 'CANCELLED'],
  FROZEN: ['ACTIVE', 'PENDING_INSTALLATION', 'CANCELLED'],
  CANCELLED: [],
  REJECTED: [],
};

export const PHYSICAL_TRANSITIONS: Record<PhysicalStatus, PhysicalStatus[]> = {
  IN_STOCK: ['RESERVED', 'SCHEDULED', 'DAMAGED', 'LOST', 'RETIRED', 'INSPECTION'],
  RESERVED: ['IN_STOCK', 'SCHEDULED', 'SHIPPED', 'DAMAGED', 'LOST'],
  IN_PRODUCTION: ['RECEIVED', 'DAMAGED', 'LOST', 'RETIRED'],
  RECEIVED: ['RESERVED', 'IN_STOCK', 'SCHEDULED', 'INSPECTION', 'DAMAGED'],
  SCHEDULED: ['SHIPPED', 'INSTALLED', 'RESERVED', 'IN_STOCK', 'DAMAGED', 'LOST'],
  SHIPPED: ['INSTALLED', 'SCHEDULED', 'DAMAGED', 'LOST'],
  INSTALLED: ['PENDING_COLLECTION', 'DAMAGED', 'LOST'],
  PENDING_COLLECTION: ['COLLECTED', 'LOST', 'INSTALLED'],
  COLLECTED: ['INSPECTION'],
  INSPECTION: ['IN_STOCK', 'RETIRED', 'DAMAGED'],
  DAMAGED: ['INSPECTION', 'PENDING_COLLECTION', 'RETIRED'],
  LOST: ['RETIRED'],
  RETIRED: [],
};

export const ROUTE_TRANSITIONS: Record<RouteStatus, RouteStatus[]> = {
  UNASSIGNED: ['ASSIGNED_PENDING', 'PERM_DISABLED'],
  ASSIGNED_PENDING: ['ACTIVE', 'UNASSIGNED', 'TEMP_DISABLED', 'PERM_DISABLED'],
  ACTIVE: ['TEMP_DISABLED', 'UNASSIGNED', 'PERM_DISABLED'],
  TEMP_DISABLED: ['ACTIVE', 'UNASSIGNED', 'ASSIGNED_PENDING', 'PERM_DISABLED'],
  PERM_DISABLED: [],
};

export const SUBSCRIPTION_LABELS: Record<SubscriptionStatus, string> = {
  DRAFT: 'טיוטה',
  PENDING_HOST_APPROVAL: 'ממתין לאישור מארח',
  PENDING_JOIN_PAYMENT: 'ממתין לתשלום הצטרפות',
  PENDING_INSTALLATION: 'ממתין להתקנה',
  ACTIVE: 'פעיל',
  PAST_DUE: 'חיוב נכשל',
  FROZEN: 'מוקפא',
  CANCELLED: 'בוטל',
  REJECTED: 'נדחה',
};

export async function transitionSubscription(
  tx: Tx,
  id: string,
  to: SubscriptionStatus,
  actor: Actor,
  opts: { reason?: string; event?: 'INSTALL_APPROVED' | 'PAYMENT_SUCCEEDED' | 'HOST_APPROVED' | string; data?: Record<string, unknown> } = {},
) {
  const s = await tx.subscription.findUniqueOrThrow({ where: { id } });
  if (s.status === to) return s;
  if (!SUBSCRIPTION_TRANSITIONS[s.status].includes(to)) {
    throw conflict(`מעבר סטטוס מנוי לא חוקי: ${SUBSCRIPTION_LABELS[s.status]} → ${SUBSCRIPTION_LABELS[to]}`);
  }
  // Guard: activation from pending installation only by an approved installation event.
  if (to === 'ACTIVE' && s.status === 'PENDING_INSTALLATION' && opts.event !== 'INSTALL_APPROVED') {
    throw conflict('אין להפעיל מנוי לפני אישור התקנה');
  }
  if (to === 'PENDING_INSTALLATION' && s.status === 'PENDING_JOIN_PAYMENT' && opts.event !== 'PAYMENT_SUCCEEDED') {
    throw conflict('מעבר להתקנה מחייב תשלום הצטרפות מאומת');
  }
  const updated = await tx.subscription.update({ where: { id }, data: { status: to, ...(opts.data ?? {}) } });
  await tx.subscriptionEvent.create({ data: { subscriptionId: id, fromStatus: s.status, toStatus: to, reason: opts.reason, actorId: actor.id ?? null } });
  await audit(tx, actor, 'Subscription', id, 'subscription.status', { before: { status: s.status }, after: { status: to }, reason: opts.reason });
  return updated;
}

export async function transitionPhysical(tx: Tx, plaqueId: string, to: PhysicalStatus, actor: Actor, reason?: string, data: Record<string, unknown> = {}) {
  const p = await tx.plaque.findUniqueOrThrow({ where: { id: plaqueId } });
  if (p.physicalStatus === to) return tx.plaque.update({ where: { id: plaqueId }, data });
  if (!PHYSICAL_TRANSITIONS[p.physicalStatus].includes(to)) throw conflict(`מעבר סטטוס פיזי לא חוקי: ${p.physicalStatus} → ${to}`);
  const updated = await tx.plaque.update({ where: { id: plaqueId }, data: { physicalStatus: to, ...data } });
  await tx.plaqueStatusEvent.create({ data: { plaqueId, axis: 'PHYSICAL', fromStatus: p.physicalStatus, toStatus: to, reason, actorId: actor.id ?? null } });
  await audit(tx, actor, 'Plaque', plaqueId, 'plaque.physical', { before: { status: p.physicalStatus }, after: { status: to }, reason });
  return updated;
}

export async function transitionRoute(tx: Tx, plaqueId: string, to: RouteStatus, actor: Actor, reason?: string, data: Record<string, unknown> = {}) {
  const r = await tx.qrRoute.findUniqueOrThrow({ where: { plaqueId } });
  if (r.status === to) return tx.qrRoute.update({ where: { plaqueId }, data });
  if (!ROUTE_TRANSITIONS[r.status].includes(to)) throw conflict(`מעבר סטטוס הפניה לא חוקי: ${r.status} → ${to}`);
  const updated = await tx.qrRoute.update({ where: { plaqueId }, data: { status: to, ...data } });
  await tx.plaqueStatusEvent.create({ data: { plaqueId, axis: 'ROUTE', fromStatus: r.status, toStatus: to, reason, actorId: actor.id ?? null } });
  await audit(tx, actor, 'QrRoute', r.id, 'route.status', { before: { status: r.status }, after: { status: to }, reason });
  return updated;
}
