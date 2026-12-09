// Plaques, QR routes, assignments, inventory & production (spec p.10–16, 53–54, 72, 76).
import QRCode from 'qrcode';
import { prisma, type Tx } from '../db.js';
import { config } from '../config.js';
import { randomCode } from '../lib/crypto.js';
import { audit, type Actor } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { getSetting } from '../lib/settings.js';
import { transitionPhysical, transitionRoute } from './state.js';
import { notifyRouteChange } from './routing.js';
import { raiseAlert, createTask } from './alerts.js';
import { requestApproval, registerApprovalExecutor } from './approvals.js';
import { nextAnchor } from '../lib/calendar.js';
import { notify } from './notifications.js';

export const plaqueUrl = (code: string) => `${config.publicBaseUrl}/q/${code}`;
export const joinUrl = (joinCode: string) => `${config.publicBaseUrl}/j/${joinCode}`;

/** Vector QR for production (SVG), high error correction, quiet zone. */
export async function qrSvg(url: string) {
  return QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'H', margin: 4, color: { dark: '#000000', light: '#ffffff' } });
}

/** Create a plaque with a unique hard-to-guess code + route (retry on collision, spec p.72 #1). */
export async function createPlaque(
  db: Tx,
  data: { kind?: 'AD' | 'JOIN'; categoryId?: string | null; physicalStatus?: 'IN_STOCK' | 'IN_PRODUCTION'; joinHostId?: string; productionOrderId?: string; supplier?: string; cost?: number; designVersion?: string },
  actor: Actor,
) {
  for (let i = 0; i < 5; i++) {
    const code = data.kind === 'JOIN' ? `JN${randomCode(6)}` : `PLQ${randomCode(6)}`;
    const exists = await db.plaque.findUnique({ where: { code } });
    if (exists) continue;
    let iconVersion: number | undefined;
    if (data.categoryId) {
      const icon = await db.categoryIcon.findFirst({ where: { categoryId: data.categoryId, isCurrent: true } });
      iconVersion = icon?.version;
    }
    const p = await db.plaque.create({
      data: {
        code,
        kind: data.kind ?? 'AD',
        categoryId: data.categoryId ?? null,
        iconVersion,
        designVersion: data.designVersion ?? 'v1',
        physicalStatus: data.physicalStatus ?? 'IN_STOCK',
        joinHostId: data.joinHostId,
        productionOrderId: data.productionOrderId,
        supplier: data.supplier,
        cost: data.cost,
        orderedAt: data.physicalStatus === 'IN_PRODUCTION' ? new Date() : null,
        route: { create: { code, status: 'UNASSIGNED' } },
      },
    });
    await audit(db, actor, 'Plaque', p.id, 'plaque.create', { after: { code, kind: p.kind, categoryId: p.categoryId } });
    return p;
  }
  throw conflict('יצירת קוד ייחודי נכשלה');
}

/** Assign plaque to advertiser (+host/subscription). Same QR, new destination; history preserved. */
export async function assignPlaque(db: Tx, plaqueId: string, advertiserId: string, hostId: string, subscriptionId: string | null, actor: Actor) {
  const p = await db.plaque.findUniqueOrThrow({ where: { id: plaqueId }, include: { route: true } });
  if (p.kind !== 'AD') throw badRequest('לא ניתן לשייך גלופת הצטרפות למפרסם');
  if (['LOST', 'RETIRED', 'DAMAGED'].includes(p.physicalStatus)) throw conflict('לא ניתן לשייך גלופה פגומה/אבודה/גרועה');
  if (p.route?.status === 'PERM_DISABLED') throw conflict('הפניה מושבתת לצמיתות');
  const a = await db.plaqueAssignment.create({ data: { plaqueId, advertiserId, hostId, subscriptionId, createdById: actor.id } }).catch((e: any) => {
    if (e?.code === 'P2002') throw conflict('לגלופה כבר קיים שיוך פעיל');
    throw e;
  });
  const sub = subscriptionId ? await db.subscription.findUnique({ where: { id: subscriptionId } }) : null;
  const target = sub?.status === 'ACTIVE' && p.physicalStatus === 'INSTALLED' ? 'ACTIVE' : 'ASSIGNED_PENDING';
  // Reassigning an already-installed plaque to an active subscription passes through ASSIGNED_PENDING so every step stays a legal, audited transition.
  const cur = (await db.qrRoute.findUniqueOrThrow({ where: { plaqueId } })).status;
  if (cur !== 'ASSIGNED_PENDING') await transitionRoute(db, plaqueId, 'ASSIGNED_PENDING', actor, 'שיוך למפרסם');
  if (target === 'ACTIVE') await transitionRoute(db, plaqueId, 'ACTIVE', actor, 'שיוך מחדש לגלופה מותקנת ומנוי פעיל');
  if (['IN_STOCK', 'RECEIVED'].includes(p.physicalStatus)) await transitionPhysical(db, plaqueId, 'RESERVED', actor, 'שוריינה למפרסם');
  await notifyRouteChange(db, p.code);
  await audit(db, actor, 'PlaqueAssignment', a.id, 'assignment.start', { after: { plaqueId, advertiserId, hostId, subscriptionId } });
  return a;
}

export async function endAssignment(db: Tx, plaqueId: string, actor: Actor, reason: string, condition?: string) {
  const a = await db.plaqueAssignment.findFirst({ where: { plaqueId, endedAt: null } });
  if (!a) return null;
  const u = await db.plaqueAssignment.update({ where: { id: a.id }, data: { endedAt: new Date(), endReason: reason, endCondition: condition } });
  const r = await db.qrRoute.findUniqueOrThrow({ where: { plaqueId } });
  if (r.status !== 'PERM_DISABLED' && r.status !== 'UNASSIGNED') await transitionRoute(db, plaqueId, 'UNASSIGNED', actor, reason, { overrideUrl: null, overrideApprovedById: null });
  await notifyRouteChange(db, r.code);
  await audit(db, actor, 'PlaqueAssignment', a.id, 'assignment.end', { after: { reason, condition } });
  return u;
}

/** Re-assign: close current, open new — same printed QR, isolated scan history (scans keep assignmentId). */
export async function reassignPlaque(plaqueId: string, advertiserId: string, hostId: string, subscriptionId: string | null, actor: Actor, reason = 'שיוך מחדש') {
  return prisma.$transaction(async (tx) => {
    await endAssignment(tx, plaqueId, actor, reason);
    return assignPlaque(tx, plaqueId, advertiserId, hostId, subscriptionId, actor);
  });
}

export async function setOverride(plaqueId: string, url: string | null, actor: Actor) {
  if (url && !/^https:\/\/[^\s]+$/i.test(url)) throw badRequest('יעד מותאם חייב להיות כתובת https תקינה');
  return prisma.$transaction(async (tx) => {
    const r = await tx.qrRoute.update({ where: { plaqueId }, data: { overrideUrl: url, overrideApprovedById: url ? actor.id : null } });
    await audit(tx, actor, 'QrRoute', r.id, url ? 'route.override.set' : 'route.override.clear', { after: { url } });
    await notifyRouteChange(tx, r.code);
    return r;
  });
}

export async function disableRoute(plaqueId: string, actor: Actor, permanent: boolean, reason: string) {
  return prisma.$transaction(async (tx) => {
    const r = await transitionRoute(tx, plaqueId, permanent ? 'PERM_DISABLED' : 'TEMP_DISABLED', actor, reason, { disabledReason: reason });
    await tx.plaque.update({ where: { id: plaqueId }, data: { disabledAt: new Date() } });
    await notifyRouteChange(tx, r.code);
    return r;
  });
}

export async function enableRoute(plaqueId: string, actor: Actor) {
  return prisma.$transaction(async (tx) => {
    const p = await tx.plaque.findUniqueOrThrow({ where: { id: plaqueId }, include: { assignments: { where: { endedAt: null }, include: { subscription: true } } } });
    const a = p.assignments[0];
    if (!a || a.subscription?.status !== 'ACTIVE' || p.physicalStatus !== 'INSTALLED') throw conflict('ניתן להפעיל הפניה רק לגלופה מותקנת עם מנוי פעיל');
    const r = await transitionRoute(tx, plaqueId, 'ACTIVE', actor, 'הפעלה ידנית', { disabledReason: null });
    await notifyRouteChange(tx, r.code);
    return r;
  });
}

/** Physical lifecycle actions from the plaques screen (14 actions, spec p.53). */
export async function physicalAction(plaqueId: string, action: string, actor: Actor, opts: { reason?: string; condition?: string } = {}) {
  return prisma.$transaction(async (tx) => {
    const p = await tx.plaque.findUniqueOrThrow({ where: { id: plaqueId } });
    switch (action) {
      case 'receive':
        return transitionPhysical(tx, plaqueId, 'RECEIVED', actor, 'התקבלה מספק', { receivedAt: new Date() });
      case 'request_collection':
        await endAssignment(tx, plaqueId, actor, opts.reason ?? 'בקשת איסוף');
        return transitionPhysical(tx, plaqueId, 'PENDING_COLLECTION', actor, opts.reason ?? 'בקשת איסוף');
      case 'collected':
        return transitionPhysical(tx, plaqueId, 'COLLECTED', actor, 'נאספה', { collectedAt: new Date() });
      case 'inspect':
        return transitionPhysical(tx, plaqueId, 'INSPECTION', actor, 'בבדיקה');
      case 'return_to_stock': {
        if (await tx.plaqueAssignment.findFirst({ where: { plaqueId, endedAt: null } })) throw conflict('יש לסיים שיוך פעיל לפני החזרה למלאי');
        return transitionPhysical(tx, plaqueId, 'IN_STOCK', actor, 'הוחזרה למלאי', { condition: opts.condition ?? p.condition });
      }
      case 'mark_damaged':
        return transitionPhysical(tx, plaqueId, 'DAMAGED', actor, opts.reason ?? 'פגומה', { condition: 'פגומה' });
      case 'mark_lost': {
        await endAssignment(tx, plaqueId, actor, 'אבדה');
        const r = await tx.qrRoute.findUniqueOrThrow({ where: { plaqueId } });
        if (r.status !== 'PERM_DISABLED') await transitionRoute(tx, plaqueId, 'PERM_DISABLED', actor, 'גלופה אבדה', { disabledReason: 'LOST' });
        await notifyRouteChange(tx, r.code);
        return transitionPhysical(tx, plaqueId, 'LOST', actor, 'אבדה');
      }
      case 'retire': {
        if (await tx.plaqueAssignment.findFirst({ where: { plaqueId, endedAt: null } })) throw conflict('יש לסיים שיוך פעיל לפני גריעה');
        const r = await tx.qrRoute.findUniqueOrThrow({ where: { plaqueId } });
        if (r.status !== 'PERM_DISABLED') await transitionRoute(tx, plaqueId, 'PERM_DISABLED', actor, 'גריעה', { disabledReason: 'RETIRED' });
        await notifyRouteChange(tx, r.code);
        return transitionPhysical(tx, plaqueId, 'RETIRED', actor, opts.reason ?? 'גריעה', { retiredAt: new Date() });
      }
      default:
        throw badRequest('פעולה לא מוכרת');
    }
  });
}

/** Replace a damaged plaque: new plaque of the same category takes over the assignment; old one goes to collection. */
export async function replaceDamaged(plaqueId: string, actor: Actor) {
  const res = await prisma.$transaction(async (tx) => {
    const old = await tx.plaque.findUniqueOrThrow({ where: { id: plaqueId }, include: { assignments: { where: { endedAt: null } } } });
    const a = old.assignments[0];
    const spare = await tx.plaque.findFirst({
      where: { kind: 'AD', categoryId: old.categoryId, physicalStatus: { in: ['IN_STOCK', 'RECEIVED'] }, assignments: { none: { endedAt: null } }, route: { status: 'UNASSIGNED' } },
      orderBy: { serial: 'asc' },
    });
    let replacement = spare;
    if (!replacement) replacement = await createPlaque(tx, { categoryId: old.categoryId, physicalStatus: 'IN_PRODUCTION' }, actor);
    if (a) {
      await endAssignment(tx, plaqueId, actor, 'החלפת גלופה פגומה', 'פגומה');
      await assignPlaque(tx, replacement.id, a.advertiserId, a.hostId, a.subscriptionId, actor);
    }
    if (old.physicalStatus !== 'DAMAGED') await transitionPhysical(tx, plaqueId, 'DAMAGED', actor, 'פגומה – הוחלפה');
    await transitionPhysical(tx, plaqueId, 'PENDING_COLLECTION', actor, 'איסוף גלופה פגומה');
    await audit(tx, actor, 'Plaque', plaqueId, 'plaque.replaced', { after: { replacement: replacement.code } });
    return { replacement, hostId: a?.hostId };
  });
  if (res.hostId && ['IN_STOCK', 'RECEIVED', 'RESERVED'].includes(res.replacement.physicalStatus)) {
    await scheduleInstallation(res.replacement.id, res.hostId, 'REPLACE', actor);
  }
  return res.replacement;
}

// ───────── inventory & production ─────────

/** After join payment: reserve a matching stock plaque, else draft a production order (never with unapproved design). */
export async function fulfilPlaqueForSubscription(subscriptionId: string, actor: Actor) {
  const s = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId }, include: { advertiser: { include: { category: true } } } });
  if (await prisma.plaqueAssignment.findFirst({ where: { subscriptionId, endedAt: null } })) return { status: 'ALREADY_ASSIGNED' };
  const categoryId = s.advertiser.categoryId;
  const stock = await prisma.plaque.findFirst({
    where: { kind: 'AD', categoryId, physicalStatus: { in: ['IN_STOCK', 'RECEIVED'] }, assignments: { none: { endedAt: null } }, route: { status: 'UNASSIGNED' } },
    orderBy: { serial: 'asc' },
  });
  if (stock) {
    await prisma.$transaction((tx) => assignPlaque(tx, stock.id, s.advertiserId, s.hostId!, s.id, actor));
    const task = await scheduleInstallation(stock.id, s.hostId!, 'INSTALL', actor, s.id);
    return { status: 'RESERVED', plaqueCode: stock.code, batchDate: task?.batchDate };
  }
  if (!s.advertiser.category.productionApproved) {
    await raiseAlert({ type: 'AI_DESIGN_PENDING', severity: 'WARNING', title: `מנוי ממתין לאישור עיצוב לייצור – ${s.advertiser.category.name}`, entityType: 'Category', entityId: categoryId, dedupeKey: `await-design-${s.id}` });
    return { status: 'AWAITING_DESIGN_APPROVAL' };
  }
  const order = await addToDraftProductionOrder(categoryId, 1, actor);
  return { status: 'PRODUCTION_DRAFT', orderNumber: order.number };
}

/** Demand = approved (paid) subscriptions without a plaque (spec p.54). */
export async function inventorySummary() {
  const cats = await prisma.category.findMany({ where: { status: { in: ['APPROVED', 'PENDING_APPROVAL'] } }, orderBy: { name: 'asc' } });
  const rows = [];
  for (const c of cats) {
    const [inStock, inProd, demand] = await Promise.all([
      prisma.plaque.count({ where: { kind: 'AD', categoryId: c.id, physicalStatus: { in: ['IN_STOCK', 'RECEIVED'] }, assignments: { none: { endedAt: null } } } }),
      prisma.plaque.count({ where: { kind: 'AD', categoryId: c.id, physicalStatus: 'IN_PRODUCTION', assignments: { none: { endedAt: null } } } }),
      prisma.subscription.count({ where: { status: { in: ['PENDING_INSTALLATION'] }, advertiser: { categoryId: c.id }, assignments: { none: { endedAt: null } } } }),
    ]);
    if (inStock || inProd || demand) rows.push({ categoryId: c.id, name: c.name, isNew: c.source === 'AI' && !c.productionApproved, productionApproved: c.productionApproved, inStock, inProduction: inProd, demand, gap: inStock + inProd - demand });
  }
  const totals = {
    available: await prisma.plaque.count({ where: { kind: 'AD', physicalStatus: { in: ['IN_STOCK', 'RECEIVED'] }, assignments: { none: { endedAt: null } } } }),
    inProduction: await prisma.plaque.count({ where: { physicalStatus: 'IN_PRODUCTION' } }),
    pendingCollection: await prisma.plaque.count({ where: { physicalStatus: 'PENDING_COLLECTION' } }),
    inspection: await prisma.plaque.count({ where: { physicalStatus: 'INSPECTION' } }),
    retiredThisYear: await prisma.plaque.count({ where: { physicalStatus: 'RETIRED', retiredAt: { gte: new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1)) } } }),
  };
  return { rows, totals };
}

async function addToDraftProductionOrder(categoryId: string, qty: number, actor: Actor) {
  const prod = (await getSetting('production')) as { defaultSupplier: string; unitCostEstimate: number; leadDays: number };
  const batch = nextAnchor(new Date(Date.now() + prod.leadDays * 86400_000));
  let order = await prisma.productionOrder.findFirst({ where: { status: 'DRAFT', supplier: prod.defaultSupplier } });
  if (!order) {
    const n = await prisma.productionOrder.count();
    order = await prisma.productionOrder.create({
      data: { number: `PO-${String(n + 1).padStart(5, '0')}`, supplier: prod.defaultSupplier, targetBatchDate: batch, requiredBy: new Date(batch.getTime() - 5 * 86400_000), createdById: actor.id },
    });
  }
  const items = ((order.notes ? JSON.parse(order.notes) : {}) as Record<string, number>);
  items[categoryId] = (items[categoryId] ?? 0) + qty;
  const total = Object.values(items).reduce((a, b) => a + b, 0);
  return prisma.productionOrder.update({ where: { id: order.id }, data: { notes: JSON.stringify(items), estimatedCost: total * prod.unitCostEstimate } });
}

export async function createProductionOrder(items: { categoryId: string; qty: number }[], actor: Actor) {
  for (const i of items) {
    const c = await prisma.category.findUnique({ where: { id: i.categoryId } });
    if (!c?.productionApproved) throw conflict(`העיצוב של "${c?.name ?? i.categoryId}" לא אושר לייצור`);
  }
  for (const i of items) await addToDraftProductionOrder(i.categoryId, i.qty, actor);
  return prisma.productionOrder.findFirst({ where: { status: 'DRAFT' }, orderBy: { createdAt: 'desc' } });
}

/** Sending an order to the supplier incurs cost → requires human approval. */
export async function submitProductionOrder(orderId: string, actor: Actor) {
  const o = await prisma.productionOrder.findUniqueOrThrow({ where: { id: orderId } });
  if (o.status !== 'DRAFT') throw conflict('ההזמנה אינה בטיוטה');
  await prisma.productionOrder.update({ where: { id: orderId }, data: { status: 'PENDING_APPROVAL' } });
  return requestApproval(prisma, { type: 'PRODUCTION_ORDER', title: `הזמנת ייצור ${o.number} · עלות משוערת ₪${o.estimatedCost / 100}`, entityType: 'ProductionOrder', entityId: o.id, payload: { orderId }, requestedById: actor.id });
}

registerApprovalExecutor('PRODUCTION_ORDER', async (tx, payload: { orderId: string }, actor) => {
  const o = await tx.productionOrder.findUniqueOrThrow({ where: { id: payload.orderId } });
  const items = (o.notes ? JSON.parse(o.notes) : {}) as Record<string, number>;
  const prod = (await getSetting('production')) as { unitCostEstimate: number; leadDays: number };
  for (const [categoryId, qty] of Object.entries(items)) {
    const c = await tx.category.findUniqueOrThrow({ where: { id: categoryId } });
    if (!c.productionApproved) throw new Error(`העיצוב של "${c.name}" לא אושר לייצור`);
    for (let i = 0; i < qty; i++) await createPlaque(tx, { categoryId, physicalStatus: 'IN_PRODUCTION', productionOrderId: o.id, supplier: o.supplier, cost: prod.unitCostEstimate }, actor);
  }
  await tx.productionOrder.update({ where: { id: o.id }, data: { status: 'SENT', sentAt: new Date(), expectedAt: new Date(Date.now() + prod.leadDays * 86400_000) } });
  await tx.expense.create({ data: { category: 'PRODUCTION', amount: o.estimatedCost, date: new Date(), description: `הזמנת ייצור ${o.number} (הערכה)`, productionOrderId: o.id, createdById: actor.id } });
});
registerApprovalExecutor('PRODUCTION_ORDER:reject', async (tx, payload: { orderId: string }) => {
  await tx.productionOrder.update({ where: { id: payload.orderId }, data: { status: 'DRAFT' } });
});

/** Receive plaques from supplier → RECEIVED; plaques for waiting subscriptions get assigned & scheduled. */
export async function receiveProductionOrder(orderId: string, actor: Actor, plaqueIds?: string[]) {
  const o = await prisma.productionOrder.findUniqueOrThrow({ where: { id: orderId }, include: { plaques: true } });
  const toReceive = o.plaques.filter((p) => p.physicalStatus === 'IN_PRODUCTION' && (!plaqueIds || plaqueIds.includes(p.id)));
  await prisma.$transaction(async (tx) => {
    for (const p of toReceive) await transitionPhysical(tx, p.id, 'RECEIVED', actor, `התקבלה מספק (${o.number})`, { receivedAt: new Date() });
    const remaining = await tx.plaque.count({ where: { productionOrderId: orderId, physicalStatus: 'IN_PRODUCTION' } });
    await tx.productionOrder.update({ where: { id: orderId }, data: { status: remaining ? 'PARTIALLY_RECEIVED' : 'RECEIVED', receivedAt: remaining ? null : new Date() } });
  });
  // Match received stock to waiting subscriptions
  const waiting = await prisma.subscription.findMany({ where: { status: 'PENDING_INSTALLATION', assignments: { none: { endedAt: null } } }, orderBy: { createdAt: 'asc' } });
  for (const s of waiting) await fulfilPlaqueForSubscription(s.id, actor).catch(() => undefined);
  return toReceive.length;
}

export async function markProductionDelayed(orderId: string, newDate: Date, actor: Actor) {
  const o = await prisma.productionOrder.update({ where: { id: orderId }, data: { status: 'DELAYED', expectedAt: newDate } });
  await audit(prisma, actor, 'ProductionOrder', orderId, 'production.delayed', { after: { expectedAt: newDate } });
  await raiseAlert({ type: 'PRODUCTION_DELAY', severity: 'WARNING', title: `עיכוב בייצור – ${o.number}`, entityType: 'ProductionOrder', entityId: orderId, dedupeKey: `po-delay-${orderId}-${newDate.toISOString().slice(0, 10)}` });
  // Spec slide 78 (production delay): new date → next installation round → message to each waiting advertiser.
  const fromPlaques = (await prisma.plaque.findMany({ where: { productionOrderId: orderId }, select: { categoryId: true }, distinct: ['categoryId'] })).map((x) => x.categoryId);
  let fromItems: string[] = [];
  try { fromItems = Object.keys(JSON.parse(o.notes ?? '{}') as Record<string, number>); } catch { /* free-text notes */ }
  const cats = [...new Set([...fromPlaques, ...fromItems])].filter((x): x is string => !!x);
  const waiting = cats.length ? await prisma.subscription.findMany({ where: { status: 'PENDING_INSTALLATION', assignments: { none: { endedAt: null } }, advertiser: { categoryId: { in: cats } } }, include: { advertiser: true } }) : [];
  const round = nextAnchor(new Date(newDate.getTime() + 86400_000));
  for (const s of waiting) {
    await prisma.subscription.update({ where: { id: s.id }, data: { expectedInstallDate: round } });
    await notify('production_delayed', { type: 'ADVERTISER', id: s.advertiserId, phone: s.advertiser.whatsapp }, { name: s.advertiser.fullName, date: round.toLocaleDateString('he-IL'), body: `שלום ${s.advertiser.fullName}, ייצור הגלופה שלך מתעכב. מועד ההתקנה המשוער החדש: ${round.toLocaleDateString('he-IL')}. נעדכן אם יהיה שינוי נוסף.` }, { dedupeKey: `po-delay-${orderId}-${s.id}-${round.toISOString().slice(0, 10)}` });
  }
  return o;
}

// ───────── installation scheduling ─────────
export async function scheduleInstallation(plaqueId: string, hostId: string, kind: 'INSTALL' | 'JOIN_INSTALL' | 'REPLACE' | 'COLLECT' | 'REPAIR', actor: Actor, subscriptionId?: string, from = new Date()) {
  const existing = await prisma.installationTask.findFirst({ where: { plaqueId, kind, status: { in: ['PLANNED', 'ASSIGNED', 'DONE_PENDING_APPROVAL'] } }, include: { batch: true } });
  if (existing) return { task: existing, batchDate: existing.batch?.date };
  const cfg = (await getSetting('installations')) as { defaultCapacity: number };
  let date = nextAnchor(new Date(from.getTime() + 86400_000));
  for (let i = 0; i < 24; i++) {
    const batch = await prisma.installationBatch.upsert({ where: { date }, create: { date, capacity: cfg.defaultCapacity }, update: {} });
    if (batch.status !== 'CLOSED') {
      const used = await prisma.installationTask.count({ where: { batchId: batch.id, status: { notIn: ['CANCELLED', 'RESCHEDULED'] } } });
      if (used < batch.capacity) {
        const task = await prisma.$transaction(async (tx) => {
          const t = await tx.installationTask.create({ data: { batchId: batch.id, plaqueId, hostId, kind, subscriptionId } });
          const p = await tx.plaque.findUniqueOrThrow({ where: { id: plaqueId } });
          if (kind !== 'COLLECT' && kind !== 'REPAIR' && ['RESERVED', 'RECEIVED', 'IN_STOCK'].includes(p.physicalStatus)) {
            await transitionPhysical(tx, plaqueId, 'SCHEDULED', actor, `שובצה לסבב ${date.toISOString().slice(0, 10)}`, { scheduledAt: date });
          }
          if (subscriptionId) await tx.subscription.update({ where: { id: subscriptionId }, data: { expectedInstallDate: date } });
          await audit(tx, actor, 'InstallationTask', t.id, 'installation.scheduled', { after: { date, kind } });
          return t;
        });
        return { task, batchDate: date };
      }
    }
    date = nextAnchor(new Date(date.getTime() + 86400_000)); // batch full → next one
  }
  throw conflict('לא נמצא סבב פנוי');
}

export async function createCollectionTask(plaqueId: string, hostId: string, actor: Actor, reason: string) {
  await createTask({ type: 'COLLECTION', title: `איסוף גלופה`, details: reason, entityType: 'Plaque', entityId: plaqueId });
  return scheduleInstallation(plaqueId, hostId, 'COLLECT', actor);
}
