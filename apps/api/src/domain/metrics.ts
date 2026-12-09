// CEO dashboard metrics — definitions per spec p.48 (proposed, pending company/accountant approval). No invented data:
// every number is computed from records; expenses are only what was captured. Each metric links to a filtered list.
import dayjs from 'dayjs';
import { prisma } from '../db.js';
import { nextAnchor } from '../lib/calendar.js';

export function rangeFor(kind: string, from?: string, to?: string) {
  const now = dayjs.utc();
  switch (kind) {
    case 'today':
      return { from: now.startOf('day').toDate(), to: now.endOf('day').toDate() };
    case 'week':
      return { from: now.startOf('week').toDate(), to: now.endOf('day').toDate() };
    case 'quarter': {
      const q = Math.floor(now.month() / 3) * 3;
      return { from: now.month(q).startOf('month').toDate(), to: now.endOf('day').toDate() };
    }
    case 'year':
      return { from: now.startOf('year').toDate(), to: now.endOf('day').toDate() };
    case 'custom':
      return { from: dayjs.utc(from).startOf('day').toDate(), to: dayjs.utc(to).endOf('day').toDate() };
    default:
      return { from: now.startOf('month').toDate(), to: now.endOf('day').toDate() };
  }
}

export async function ceoDashboard(kind = 'month', from?: string, to?: string) {
  const r = rangeFor(kind, from, to);
  const inRange = { gte: r.from, lte: r.to };
  const sum = async (where: object) => (await prisma.payment.aggregate({ _sum: { amount: true }, where })).
    _sum.amount ?? 0;

  const [monthlyCollected, joinCollected, refunds, commissionsPayable, commissionsInRange, expenses, failed] = await Promise.all([
    sum({ kind: 'MONTHLY', status: { in: ['SUCCEEDED', 'PARTIALLY_REFUNDED', 'REFUNDED'] }, settledAt: inRange }),
    sum({ kind: 'JOIN_FEE', status: { in: ['SUCCEEDED', 'PARTIALLY_REFUNDED', 'REFUNDED'] }, settledAt: inRange }),
    prisma.refund.aggregate({ _sum: { amount: true }, where: { status: 'EXECUTED', executedAt: inRange } }),
    prisma.hostCommission.aggregate({ _sum: { amount: true }, where: { status: { in: ['ACCRUED', 'LOCKED'] } } }),
    prisma.hostCommission.aggregate({ _sum: { amount: true }, where: { createdAt: inRange } }),
    prisma.expense.aggregate({ _sum: { amount: true }, where: { date: inRange } }),
    prisma.payment.aggregate({ _sum: { amount: true }, _count: true, where: { status: 'FAILED' } }),
  ]);
  const refundAmt = refunds._sum.amount ?? 0;
  const subscriptionRevenue = monthlyCollected - refundAmt;
  const totalRevenue = subscriptionRevenue + joinCollected;
  const commissions = commissionsInRange._sum.amount ?? 0;
  const companyShare = totalRevenue - commissions;
  const exp = expenses._sum.amount ?? 0;

  const active = await prisma.subscription.findMany({ where: { status: 'ACTIVE' }, select: { priceMonthly: true, plan: { select: { code: true } } } });
  const mrr = active.reduce((s, x) => s + x.priceMonthly, 0);
  const plannedInstall = await prisma.subscription.aggregate({ _sum: { priceMonthly: true }, where: { status: 'PENDING_INSTALLATION', expectedInstallDate: { not: null } } });
  const scheduledCancels = await prisma.subscription.aggregate({ _sum: { priceMonthly: true }, where: { status: 'ACTIVE', cancelRequestedAt: { not: null } } });
  const forecast = mrr + (plannedInstall._sum.priceMonthly ?? 0) - (scheduledCancels._sum.priceMonthly ?? 0);

  // expected = monthly charges due in range for active subscriptions (computed from schedule)
  const expectedRows = await prisma.payment.aggregate({ _sum: { amount: true }, where: { kind: 'MONTHLY', createdAt: inRange } });
  const expected = expectedRows._sum.amount ?? 0;

  const activeAtStart = await prisma.subscriptionEvent.findMany({ where: { at: { lt: r.from } }, orderBy: { at: 'asc' }, select: { subscriptionId: true, toStatus: true } });
  const lastStatus = new Map<string, string>();
  for (const e of activeAtStart) lastStatus.set(e.subscriptionId, e.toStatus);
  const activeStart = [...lastStatus.values()].filter((s) => s === 'ACTIVE' || s === 'PAST_DUE').length;
  const cancellations = await prisma.subscriptionEvent.count({ where: { toStatus: 'CANCELLED', at: inRange } });
  const newJoiners = await prisma.subscriptionEvent.count({ where: { toStatus: 'PENDING_INSTALLATION', at: inRange } });

  const [activeHosts, newHosts, plaqueCounts, pendingApprovals, aiPending, openTasks, incidents] = await Promise.all([
    prisma.host.count({ where: { status: 'ACTIVE' } }),
    prisma.host.count({ where: { activatedAt: inRange } }),
    prisma.plaque.groupBy({ by: ['physicalStatus'], _count: true, where: { kind: 'AD' } }),
    prisma.approvalRequest.count({ where: { status: { in: ['PENDING', 'FAILED'] } } }),
    prisma.category.count({ where: { status: 'PENDING_APPROVAL' } }),
    prisma.workTask.count({ where: { status: { not: 'DONE' } } }),
    prisma.alert.count({ where: { status: { not: 'CLOSED' }, severity: 'CRITICAL' } }),
  ]);
  const pc = (s: string) => plaqueCounts.find((x) => x.physicalStatus === s)?._count ?? 0;
  const activeRoutes = await prisma.qrRoute.count({ where: { status: 'ACTIVE' } });
  const nextBatch = await prisma.installationBatch.findFirst({ where: { date: { gte: dayjs.utc().startOf('day').toDate() }, status: { not: 'CLOSED' } }, orderBy: { date: 'asc' } });

  const byPlan = { BASIC: active.filter((a) => a.plan.code === 'BASIC').length, PLUS: active.filter((a) => a.plan.code === 'PLUS').length };

  // monthly series (last 12 months): collected vs expected
  const series = [];
  for (let i = 11; i >= 0; i--) {
    const m = dayjs.utc().subtract(i, 'month');
    const w = { gte: m.startOf('month').toDate(), lte: m.endOf('month').toDate() };
    const [col, exp2] = await Promise.all([
      sum({ status: { in: ['SUCCEEDED', 'PARTIALLY_REFUNDED', 'REFUNDED'] }, settledAt: w }),
      sum({ kind: { in: ['MONTHLY', 'JOIN_FEE'] }, createdAt: w }),
    ]);
    series.push({ month: m.format('MM/YY'), collected: col / 100, expected: exp2 / 100 });
  }
  const activity = [];
  for (let i = 6; i >= 0; i--) {
    const d = dayjs.utc().subtract(i, 'month');
    const w = { gte: d.startOf('month').toDate(), lte: d.endOf('month').toDate() };
    const [scans, visits, clicks] = await Promise.all([
      prisma.scanEvent.count({ where: { at: w, isBot: false, isDuplicate: false, type: { in: ['REDIRECT_WHATSAPP', 'REDIRECT_CARD', 'OVERRIDE'] } } }),
      prisma.cardVisit.count({ where: { at: w, isBot: false, isDuplicate: false } }),
      prisma.contactClick.count({ where: { at: w, isBot: false } }),
    ]);
    activity.push({ month: d.format('MM/YY'), scans, visits, clicks });
  }
  const topHostsRaw = await prisma.subscription.groupBy({ by: ['hostId'], where: { status: 'ACTIVE', hostId: { not: null } }, _count: true, orderBy: { _count: { hostId: 'desc' } }, take: 5 });
  const hostNames = await prisma.host.findMany({ where: { id: { in: topHostsRaw.map((h) => h.hostId!) } } });
  const topHosts = topHostsRaw.map((h) => ({ hostId: h.hostId, name: hostNames.find((x) => x.id === h.hostId)?.businessName, count: h._count }));
  const topCatsRaw = await prisma.advertiser.groupBy({ by: ['categoryId'], where: { subscriptions: { some: { status: { in: ['ACTIVE', 'PENDING_INSTALLATION', 'PENDING_HOST_APPROVAL', 'PENDING_JOIN_PAYMENT'] } } } }, _count: true, orderBy: { _count: { categoryId: 'desc' } }, take: 5 });
  const catNames = await prisma.category.findMany({ where: { id: { in: topCatsRaw.map((c) => c.categoryId) } } });
  const topCategories = topCatsRaw.map((c) => ({ categoryId: c.categoryId, name: catNames.find((x) => x.id === c.categoryId)?.name, count: c._count }));

  // Period-over-period trend: the same flow metrics over the equivalent previous window (e.g. month-to-date vs the same
  // days last month). Only measured values; a metric with no previous activity has no % change (null), never a guess.
  const shift: Record<string, [number, dayjs.ManipulateType]> = { today: [1, 'day'], week: [1, 'week'], quarter: [3, 'month'], year: [1, 'year'] };
  const [n, unit] = shift[kind] ?? (kind === 'custom' ? [r.to.getTime() - r.from.getTime() + 1, 'millisecond'] : [1, 'month']);
  const prev = { gte: dayjs.utc(r.from).subtract(n, unit).toDate(), lte: dayjs.utc(r.to).subtract(n, unit).toDate() };
  const flow = async (w: { gte: Date; lte: Date }) => {
    const [rev, refund, joiners, cancels, hosts, scans, visits, clicks] = await Promise.all([
      sum({ kind: { in: ['MONTHLY', 'JOIN_FEE'] }, status: { in: ['SUCCEEDED', 'PARTIALLY_REFUNDED', 'REFUNDED'] }, settledAt: w }),
      prisma.refund.aggregate({ _sum: { amount: true }, where: { status: 'EXECUTED', executedAt: w } }),
      prisma.subscriptionEvent.count({ where: { toStatus: 'PENDING_INSTALLATION', at: w } }),
      prisma.subscriptionEvent.count({ where: { toStatus: 'CANCELLED', at: w } }),
      prisma.host.count({ where: { activatedAt: w } }),
      prisma.scanEvent.count({ where: { at: w, isBot: false, isDuplicate: false, type: { in: ['REDIRECT_WHATSAPP', 'REDIRECT_CARD', 'OVERRIDE'] } } }),
      prisma.cardVisit.count({ where: { at: w, isBot: false, isDuplicate: false } }),
      prisma.contactClick.count({ where: { at: w, isBot: false } }),
    ]);
    return { revenue: rev - (refund._sum.amount ?? 0), newJoiners: joiners, cancellations: cancels, newHosts: hosts, scans, visits, clicks };
  };
  const [cur, before] = await Promise.all([flow(inRange), flow(prev)]);
  const trend = Object.fromEntries(Object.keys(cur).map((k) => {
    const a = cur[k as keyof typeof cur]; const b = before[k as keyof typeof before];
    return [k, { current: a, previous: b, change: b ? (a - b) / b : null }];
  }));

  return {
    range: { kind, from: r.from, to: r.to, previousFrom: prev.gte, previousTo: prev.lte },
    trend,
    finance: {
      subscriptionRevenue, joinRevenue: joinCollected, totalRevenue, commissionsPayable: commissionsPayable._sum.amount ?? 0, companyShare,
      expenses: exp, operatingProfit: companyShare - exp, mrr, forecast, expected, collected: monthlyCollected,
      failedAmount: failed._sum.amount ?? 0, failedCount: failed._count,
    },
    growth: {
      activeHosts, newHosts, activeSubscriptions: active.length, byPlan, newJoiners, cancellations,
      churnRate: activeStart ? cancellations / activeStart : null,
      avgSubsPerHost: activeHosts ? active.length / activeHosts : null,
      avgRevenuePerHost: activeHosts ? totalRevenue / activeHosts : null,
    },
    operations: {
      inProduction: pc('IN_PRODUCTION'), pendingInstall: pc('SCHEDULED') + pc('RESERVED') + pc('RECEIVED'), activePlaques: activeRoutes,
      pendingCollection: pc('PENDING_COLLECTION'), inStock: pc('IN_STOCK'), nextBatch: nextBatch?.date ?? nextAnchor(new Date()),
      pendingApprovals, aiPending, openTasks, incidents,
    },
    charts: { series, activity, topHosts, topCategories },
    definitionsStatus: 'PROPOSED', // definitions pending company & accountant approval (spec p.48)
  };
}

export async function writeDailySnapshot() {
  const d = dayjs.utc().startOf('day').toDate();
  const m = await ceoDashboard('month');
  await prisma.dailySnapshot.upsert({ where: { date: d }, create: { date: d, metrics: m as never }, update: { metrics: m as never } });
}

/** Alert: abnormal drop in subscriptions per host (threshold configurable). */
export async function detectSubscriberDrops(thresholdPct: number) {
  const hosts = await prisma.host.findMany({ where: { status: 'ACTIVE' } });
  const monthAgo = dayjs.utc().subtract(30, 'day').toDate();
  const out = [];
  for (const h of hosts) {
    const now = await prisma.subscription.count({ where: { hostId: h.id, status: 'ACTIVE' } });
    const cancelled = await prisma.subscription.count({ where: { hostId: h.id, status: 'CANCELLED', cancelledAt: { gte: monthAgo } } });
    const before = now + cancelled;
    if (before >= 3 && cancelled / before >= thresholdPct / 100) out.push({ host: h, pct: Math.round((cancelled / before) * 100) });
  }
  return out;
}
