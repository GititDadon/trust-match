// Read models for the advertiser and host personal areas. Ownership is ALWAYS taken from the session, never from input.
// The host DTO is a dedicated, minimal shape: contract-tested to never leak forbidden fields (spec p.45).
import { signedFileUrl } from '../providers/storage.js';
import dayjs from 'dayjs';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { SUBSCRIPTION_LABELS } from './state.js';
import { iconSvg } from '../ai/icons.js';
import { nextAnchor } from '../lib/calendar.js';
import { rateFor } from './billing.js';
import { cardPolicy, cardVisibilityFrom } from './cards.js';
import { getSetting } from '../lib/settings.js';
import { commissionOf } from '../lib/money.js';

const features = (f: unknown) => (f ?? {}) as Record<string, boolean>;

export async function advertiserHome(advertiserId: string) {
  const a = await prisma.advertiser.findUniqueOrThrow({
    where: { id: advertiserId },
    include: { category: { include: { icons: { where: { isCurrent: true } } } }, card: true, subscriptions: { orderBy: { createdAt: 'desc' }, include: { plan: true, host: true } } },
  });
  const s = a.subscriptions.find((x) => !['CANCELLED', 'REJECTED'].includes(x.status)) ?? a.subscriptions[0];
  const f = features(s?.plan.features);
  const month = { gte: dayjs.utc().startOf('month').toDate() };
  const agg = await prisma.activityDaily.findMany({ where: { advertiserId, date: month } });
  const last = await prisma.activityDaily.findFirst({ where: { advertiserId }, orderBy: { updatedAt: 'desc' } });
  const clicks = agg.reduce((n, r) => n + Object.values((r.clicks ?? {}) as Record<string, number>).reduce((x, y) => x + y, 0), 0);
  const assignment = s ? await prisma.plaqueAssignment.findFirst({ where: { subscriptionId: s.id, endedAt: null }, include: { plaque: { include: { route: true } } } }) : null;
  // The one visibility rule (cardVisibility) decides whether the home screen offers sharing, as everywhere else (QA 06).
  const vis = f.card && a.card ? cardVisibilityFrom(a.card, a.subscriptions, await cardPolicy()) : null;
  return {
    advertiser: { fullName: a.fullName, businessName: a.businessName, advCode: a.advCode, category: a.category.name, icon: a.category.icons[0]?.svg ?? iconSvg('generic'), imageUrl: a.imageFileId ? signedFileUrl(a.imageFileId, 3600) : null, phone: a.phone, whatsapp: a.whatsapp, email: a.email },
    subscription: s ? { id: s.id, status: s.status, statusLabel: SUBSCRIPTION_LABELS[s.status], plan: { code: s.plan.code, name: s.plan.name, features: f }, hostName: s.host?.businessName ?? null, cancelRequested: !!s.cancelRequestedAt } : null,
    metrics: last
      ? {
          scans: agg.reduce((n, r) => n + r.scans, 0),
          visits: f.stats_visits ? agg.reduce((n, r) => n + r.visitsPlaque + r.visitsShare + r.visitsDirect, 0) : undefined,
          clicks: f.stats_clicks ? clicks : undefined,
          updatedAt: last.updatedAt,
        }
      : null, // no data → UI shows "—" + last update, never a fake zero
    plaque: assignment ? { code: assignment.plaque.code, physicalStatus: assignment.plaque.physicalStatus, routeStatus: assignment.plaque.route?.status, installedAt: assignment.plaque.installedAt } : null,
    card: f.card && a.card && vis ? { slug: a.card.slug, status: a.card.status, isPublic: vis.isPublic, statusLabel: vis.label, url: `${config.publicBaseUrl}/c/${a.card.slug}`, plaqueUrl: assignment ? `${config.publicBaseUrl}/q/${assignment.plaque.code}` : null } : null,
  };
}

const STEP_LABELS = [
  ['REGISTERED', 'ההרשמה הושלמה'],
  ['APPROVED', 'ההצטרפות אושרה'],
  ['PREPARING', 'הגלופה בהכנה / בייצור'],
  ['READY', 'הגלופה מוכנה'],
  ['SCHEDULED', 'שובצה להתקנה'],
  ['SHIPPED', 'נשלחה'],
  ['INSTALLED', 'הותקנה'],
  ['ACTIVE', 'פעילה'],
] as const;

/** Plaque tracking derived from server state machines (spec p.41). */
export async function plaqueTracking(advertiserId: string) {
  const s = await prisma.subscription.findFirst({ where: { advertiserId, status: { notIn: ['CANCELLED', 'REJECTED'] } }, orderBy: { createdAt: 'desc' }, include: { host: true, events: { orderBy: { at: 'asc' } } } });
  if (!s) return null;
  const a = await prisma.plaqueAssignment.findFirst({ where: { subscriptionId: s.id }, orderBy: { startedAt: 'desc' }, include: { plaque: { include: { statusEvents: { orderBy: { at: 'asc' } }, route: true } } } });
  const ev = (to: string) => s.events.find((e) => e.toStatus === to)?.at ?? null;
  const pev = (to: string) => a?.plaque.statusEvents.find((e) => e.axis === 'PHYSICAL' && e.toStatus === to)?.at ?? null;
  const dates: Record<string, Date | null> = {
    REGISTERED: ev('PENDING_HOST_APPROVAL'),
    APPROVED: ev('PENDING_JOIN_PAYMENT'),
    PREPARING: a ? a.startedAt : null,
    READY: pev('RECEIVED') ?? (a && a.plaque.physicalStatus !== 'IN_PRODUCTION' ? a.startedAt : null),
    SCHEDULED: pev('SCHEDULED'),
    SHIPPED: pev('SHIPPED'),
    INSTALLED: a?.plaque.installedAt ?? null,
    ACTIVE: s.activatedAt,
  };
  const showShipped = !!dates.SHIPPED;
  const expected = s.expectedInstallDate;
  const delayed = !!expected && !dates.INSTALLED && dayjs.utc(expected).endOf('day').isBefore(dayjs.utc());
  return {
    orderId: a?.plaque.code ?? null,
    hostName: s.host?.businessName ?? null,
    expectedInstallDate: expected,
    nextBatch: nextAnchor(new Date()),
    delayed,
    steps: STEP_LABELS.filter(([k]) => k !== 'SHIPPED' || showShipped).map(([k, label]) => ({ key: k, label, date: dates[k], done: !!dates[k] })),
  };
}

export async function advertiserStats(advertiserId: string, days: number, from?: string, to?: string) {
  const s = await prisma.subscription.findFirst({ where: { advertiserId }, orderBy: { createdAt: 'desc' }, include: { plan: true } });
  const f = features(s?.plan.features);
  const start = from ? dayjs.utc(from).startOf('day') : dayjs.utc().subtract(days - 1, 'day').startOf('day');
  const end = to ? dayjs.utc(to).endOf('day') : dayjs.utc().endOf('day');
  const rows = await prisma.activityDaily.findMany({ where: { advertiserId, date: { gte: start.toDate(), lte: end.toDate() } }, orderBy: { date: 'asc' } });
  const byDay = new Map(rows.map((r) => [dayjs.utc(r.date).format('YYYY-MM-DD'), r]));
  const series = [];
  for (let d = start; !d.isAfter(end, 'day'); d = d.add(1, 'day')) {
    const r = byDay.get(d.format('YYYY-MM-DD'));
    series.push({ date: d.format('DD/MM'), scans: r?.scans ?? 0, visits: f.stats_visits ? (r ? r.visitsPlaque + r.visitsShare + r.visitsDirect : 0) : undefined });
  }
  const clicks: Record<string, number> = {};
  for (const r of rows) for (const [k, v] of Object.entries((r.clicks ?? {}) as Record<string, number>)) clicks[k] = (clicks[k] ?? 0) + v;
  return {
    plan: s?.plan.code,
    series,
    totals: {
      scans: rows.reduce((n, r) => n + r.scans, 0),
      visitsFromPlaque: f.stats_visits ? rows.reduce((n, r) => n + r.visitsPlaque, 0) : undefined,
      visitsFromShare: f.stats_visits ? rows.reduce((n, r) => n + r.visitsShare + r.visitsDirect, 0) : undefined,
      clicksByChannel: f.stats_clicks ? clicks : undefined,
    },
    updatedAt: rows.length ? rows.reduce((m, r) => (r.updatedAt > m ? r.updatedAt : m), rows[0]!.updatedAt) : null,
    disclaimer: 'המספרים מציגים פעילות (סריקות, כניסות ולחיצות) ואינם מעידים על לקוחות או עסקאות שנסגרו',
  };
}

export async function advertiserSubscription(advertiserId: string) {
  const s = await prisma.subscription.findFirst({ where: { advertiserId, status: { notIn: ['REJECTED'] } }, orderBy: { createdAt: 'desc' }, include: { plan: true } });
  if (!s) return null;
  const pays = await prisma.payment.findMany({ where: { advertiserId, status: { in: ['SUCCEEDED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'FAILED'] } }, orderBy: { createdAt: 'desc' }, include: { documents: true } });
  const upgrades = await prisma.plan.findMany({ where: { status: 'ACTIVE', visibleInSignup: true, monthlyPrice: { gt: s.priceMonthly } } });
  return {
    id: s.id,
    status: s.status,
    statusLabel: SUBSCRIPTION_LABELS[s.status],
    plan: { code: s.plan.code, name: s.plan.name },
    priceMonthly: s.priceMonthly,
    billingDay: s.billingDay,
    nextChargeDate: s.nextChargeDate,
    card: s.cardLast4 ? { last4: s.cardLast4, expiry: s.cardExpiry } : null,
    cancelRequested: !!s.cancelRequestedAt,
    payments: pays.map((p) => ({ id: p.id, date: p.settledAt ?? p.createdAt, kind: p.kind, amount: p.amount, status: p.status, documents: p.documents.map((d) => ({ id: d.id, number: d.number, kind: d.kind })) })),
    upgrades: upgrades.map((p) => ({ id: p.id, code: p.code, name: p.name, monthlyPrice: p.monthlyPrice })),
  };
}

// ─────────────────────────── HOST (restricted DTO) ───────────────────────────
export interface HostPortalDTO {
  businessName: string;
  activeSubscriptions: number;
  pendingInstallation: number;
  expectedIncomeThisMonth: number | 'UPDATING';
  accrued: number | 'UPDATING';
  nextPaymentDate: string;
  payments: { date: string; amount: number; status: 'PAID' }[];
  installations: { date: string; plaques: number }[];
  support: { phone: string; hours: string };
}

/** Allowed fields only. Never: prices, rates, per-subscriber income, splits, company revenue, advertiser details,
 *  other hosts, internal ops, join code/QR. */
export async function hostPortal(hostId: string): Promise<HostPortalDTO> {
  const h = await prisma.host.findUniqueOrThrow({ where: { id: hostId } });
  const active = await prisma.subscription.findMany({ where: { hostId, status: 'ACTIVE' }, include: { plan: true } });
  const pendingInstallation = await prisma.subscription.count({ where: { hostId, status: 'PENDING_INSTALLATION' } });
  let expected = 0;
  for (const s of active) expected += commissionOf(s.priceMonthly, await rateFor(prisma, hostId, Number(s.plan.hostShareRate), new Date()));
  const inflight = await prisma.payment.count({ where: { status: { in: ['PROCESSING', 'UNKNOWN'] }, subscription: { hostId } } });
  const accruedAgg = await prisma.hostCommission.aggregate({ _sum: { amount: true }, where: { hostId, status: { in: ['ACCRUED', 'LOCKED'] } } });
  const payouts = await prisma.payout.findMany({ where: { hostId, status: 'PAID' }, orderBy: { paidAt: 'desc' }, take: 24 });
  const batches = await prisma.installationTask.groupBy({ by: ['batchId'], where: { hostId, status: { in: ['PLANNED', 'ASSIGNED'] }, batchId: { not: null } }, _count: true });
  const bInfo = await prisma.installationBatch.findMany({ where: { id: { in: batches.map((b) => b.batchId!) } } });
  const payoutDay = (await getSetting('billing.payoutDay')) as number;
  return {
    businessName: h.businessName,
    activeSubscriptions: active.length,
    pendingInstallation,
    expectedIncomeThisMonth: inflight ? 'UPDATING' : expected,
    accrued: inflight ? 'UPDATING' : Math.max(0, accruedAgg._sum.amount ?? 0),
    nextPaymentDate: nextAnchor(new Date(Date.now() + 86400_000), [payoutDay]).toISOString().slice(0, 10),
    payments: payouts.map((p) => ({ date: (p.paidAt ?? p.updatedAt).toISOString().slice(0, 10), amount: p.amount, status: 'PAID' as const })),
    installations: batches
      .map((b) => ({ date: bInfo.find((x) => x.id === b.batchId)!.date.toISOString().slice(0, 10), plaques: b._count }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    support: { phone: process.env.SUPPORT_PHONE ?? '03-0000000', hours: "א'–ה' 9:00–17:00" },
  };
}

export const HOST_DTO_KEYS = ['businessName', 'activeSubscriptions', 'pendingInstallation', 'expectedIncomeThisMonth', 'accrued', 'nextPaymentDate', 'payments', 'installations', 'support'];
