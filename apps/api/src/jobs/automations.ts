// Scheduled automations (spec p.63-64, appendix "automations"). Each run is enqueued as a Job with a per-period
// dedupeKey, so multiple app instances / restarts never run the same automation twice for the same period.
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';
import { prisma } from '../db.js';
import { enqueue, registerJob } from './queue.js';
import { logger } from '../lib/logger.js';
import { getSetting } from '../lib/settings.js';
import { reconcilePayment, reprocessWebhooks, runDunningRetries, runMonthlyBilling } from '../domain/billing.js';
import { preparePayouts, prevMonth } from '../domain/payouts.js';
import { remindAbandonedDrafts, remindHostApprovals } from '../domain/registration.js';
import { sendInstallerLists } from '../domain/installations.js';
import { detectSubscriberDrops, writeDailySnapshot } from '../domain/metrics.js';
import { raiseAlert } from '../domain/alerts.js';
import { notify, recipientForAdvertiser } from '../domain/notifications.js';
import { SYSTEM } from '../lib/audit.js';
import { flushEvents } from '../domain/events.js';

dayjs.extend(utc);
dayjs.extend(timezone);
export const TZ = 'Asia/Jerusalem';

interface Automation {
  key: string;
  /** Returns the period id if the automation is due now, else null. */
  due: (now: dayjs.Dayjs) => string | null | Promise<string | null>;
  run: (period: string) => Promise<unknown>;
}

const daily = (hour: number) => (now: dayjs.Dayjs) => (now.hour() >= hour ? now.format('YYYY-MM-DD') : null);
const everyMinutes = (m: number) => (now: dayjs.Dayjs) => `${now.format('YYYY-MM-DDTHH')}:${Math.floor(now.minute() / m)}`;

export const AUTOMATIONS: Automation[] = [
  { key: 'billing.monthly', due: daily(6), run: () => runMonthlyBilling(new Date()) },
  { key: 'billing.dunning', due: daily(9), run: () => runDunningRetries(new Date()) },
  {
    key: 'payouts.prepare',
    due: (now) => (now.date() === 1 && now.hour() >= 8 ? now.format('YYYY-MM') : null),
    run: async () => {
      const r = await preparePayouts(prevMonth(), SYSTEM);
      await raiseAlert({ type: 'SYSTEM', title: `הוכנו ${r.length} תשלומים למארחים לחודש ${prevMonth()} – ממתינים לאישור`, dedupeKey: `payouts-ready-${prevMonth()}` });
      return r.length;
    },
  },
  { key: 'billing.reconcile', due: daily(5), run: () => dailyReconciliation() },
  { key: 'billing.webhooksRetry', due: everyMinutes(5), run: () => reprocessWebhooks() },
  { key: 'reminders.drafts', due: daily(11), run: () => remindAbandonedDrafts() },
  { key: 'reminders.hostApprovals', due: daily(10), run: () => remindHostApprovals() },
  { key: 'installations.lists', due: daily(16), run: () => sendInstallerLists(new Date()) },
  { key: 'metrics.snapshot', due: daily(1), run: () => writeDailySnapshot() },
  { key: 'qr.healthCheck', due: daily(3), run: () => qrHealthCheck() },
  { key: 'alerts.checks', due: daily(7), run: () => alertChecks() },
  {
    key: 'reports.monthly',
    due: async (now) => {
      const cfg = (await getSetting('reports.monthly')) as { day: number; hour: number };
      return now.date() === cfg.day && now.hour() >= cfg.hour ? now.format('YYYY-MM') : null;
    },
    run: () => monthlyActivityReports(),
  },
];

for (const a of AUTOMATIONS) {
  registerJob(`auto.${a.key}`, async (p: { period: string }) => {
    const t0 = Date.now();
    const result = await a.run(p.period);
    logger.info({ automation: a.key, period: p.period, result, ms: Date.now() - t0 }, 'automation done');
  });
}

/** Called every minute by the server: enqueue every due automation once per period. */
export async function tickAutomations(now = dayjs().tz(TZ)) {
  for (const a of AUTOMATIONS) {
    const period = await a.due(now);
    if (period) await enqueue(`auto.${a.key}`, { period }, { dedupeKey: `auto:${a.key}:${period}`, maxAttempts: 3 });
  }
}

let timer: NodeJS.Timeout | null = null;
export function startScheduler(intervalMs = 60_000) {
  if (timer) return;
  const tick = () => {
    tickAutomations().catch((e) => logger.error(e, 'scheduler tick failed'));
    flushEvents().catch((e) => logger.error(e, 'event flush failed'));
  };
  tick();
  timer = setInterval(tick, intervalMs);
}
export function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}

/** Daily reconciliation with the payment provider: payments stuck in PENDING/UNKNOWN for over an hour are resolved
 *  from the provider's record (never by retrying blindly), and anything still unresolved raises an alert. */
export async function dailyReconciliation() {
  const stuck = await prisma.payment.findMany({ where: { status: { in: ['PENDING', 'UNKNOWN'] }, updatedAt: { lt: new Date(Date.now() - 3600_000) } }, select: { id: true } });
  const out: Record<string, number> = {};
  for (const p of stuck) {
    const r = await reconcilePayment(p.id).catch(() => 'ERROR' as const);
    out[r] = (out[r] ?? 0) + 1;
  }
  const unresolved = (out.NOT_FOUND ?? 0) + (out.ERROR ?? 0);
  if (unresolved) await raiseAlert({ type: 'BILLING_FAILURE', severity: 'WARNING', title: `${unresolved} תשלומים לא הוסדרו בהתאמה היומית מול ספק הסליקה`, dedupeKey: `reconcile-${new Date().toISOString().slice(0, 10)}` });
  return out;
}

/** Daily QR health check: every route's status must agree with its subscription / physical state. */
export async function qrHealthCheck() {
  const issues: string[] = [];
  const routes = await prisma.qrRoute.findMany({
    where: { status: { in: ['ACTIVE', 'ASSIGNED_PENDING'] } },
    include: { plaque: { include: { assignments: { where: { endedAt: null }, include: { subscription: true } } } } },
  });
  for (const r of routes) {
    if (r.plaque.kind === 'JOIN') continue;
    const a = r.plaque.assignments[0];
    if (!a) issues.push(`${r.code}: נתיב פעיל ללא שיוך`);
    else if (r.status === 'ACTIVE' && a.subscription && a.subscription.status !== 'ACTIVE') issues.push(`${r.code}: נתיב פעיל אך המנוי ${a.subscription.status}`);
    if (r.status === 'ACTIVE' && r.plaque.physicalStatus !== 'INSTALLED') issues.push(`${r.code}: נתיב פעיל אך הגלופה ${r.plaque.physicalStatus}`);
  }
  const activeSubs = await prisma.subscription.findMany({ where: { status: 'ACTIVE' }, include: { assignments: { where: { endedAt: null }, include: { plaque: { include: { route: true } } } } } });
  for (const s of activeSubs) {
    if (!s.assignments.some((a) => a.plaque.route?.status === 'ACTIVE')) issues.push(`מנוי ${s.id}: פעיל ללא גלופה פעילה`);
  }
  if (issues.length) {
    await raiseAlert({ type: 'SYSTEM', severity: 'WARNING', title: `בדיקת תקינות QR: ${issues.length} חריגות`, dedupeKey: `qr-health-${dayjs().format('YYYY-MM-DD')}` });
    await prisma.workTask.create({ data: { type: 'QR_HEALTH', title: 'חריגות בבדיקת תקינות QR', details: issues.slice(0, 100).join('\n') } });
  }
  return issues.length;
}

/** Threshold-based alerts: not collected, production delay, zero scans, subscriber drop (all thresholds are settings). */
export async function alertChecks() {
  const t = (await getSetting('alerts.thresholds')) as { subscriberDropPct: number; notCollectedDays: number; productionDelayDays: number; zeroScanDays: number };
  const today = dayjs().format('YYYY-MM-DD');
  let n = 0;
  const pending = await prisma.plaque.findMany({ where: { physicalStatus: 'PENDING_COLLECTION', updatedAt: { lt: dayjs().subtract(t.notCollectedDays, 'day').toDate() } } });
  for (const p of pending) {
    await raiseAlert({ type: 'NOT_COLLECTED', severity: 'WARNING', title: `גלופה ${p.code} ממתינה לאיסוף מעל ${t.notCollectedDays} ימים`, entityType: 'Plaque', entityId: p.id, dedupeKey: `not-collected-${p.id}` });
    n++;
  }
  const late = await prisma.productionOrder.findMany({ where: { status: { in: ['SENT', 'DELAYED', 'PARTIALLY_RECEIVED'] }, expectedAt: { lt: dayjs().subtract(t.productionDelayDays, 'day').toDate() } } });
  for (const o of late) {
    await raiseAlert({ type: 'PRODUCTION_DELAY', severity: 'WARNING', title: `הזמנת ייצור ${o.number} מתעכבת`, entityType: 'ProductionOrder', entityId: o.id, dedupeKey: `prod-late-${o.id}-${today}` });
    n++;
  }
  const since = dayjs().subtract(t.zeroScanDays, 'day').toDate();
  const installed = await prisma.plaque.findMany({ where: { kind: 'AD', physicalStatus: 'INSTALLED', installedAt: { lt: since }, route: { status: 'ACTIVE' } }, select: { id: true, code: true } });
  for (const p of installed) {
    const c = await prisma.scanEvent.count({ where: { plaqueId: p.id, at: { gte: since }, isBot: false } });
    if (!c) {
      await raiseAlert({ type: 'SYSTEM', severity: 'INFO', title: `גלופה ${p.code} ללא סריקות ${t.zeroScanDays} ימים – לבדוק תקינות או מיקום`, entityType: 'Plaque', entityId: p.id, dedupeKey: `zero-scan-${p.id}-${dayjs().format('YYYY-MM')}` });
      n++;
    }
  }
  for (const d of await detectSubscriberDrops(t.subscriberDropPct)) {
    await raiseAlert({ type: 'SUBSCRIBER_DROP', severity: 'WARNING', title: `ירידה של ${d.pct}% במנויים אצל ${d.host.businessName}`, entityType: 'Host', entityId: d.host.id, dedupeKey: `drop-${d.host.id}-${dayjs().format('YYYY-MM')}` });
    n++;
  }
  return n;
}

/** Monthly activity summary to each active advertiser (scans, visits, clicks of the previous month). */
export async function monthlyActivityReports() {
  const from = dayjs().subtract(1, 'month').startOf('month');
  const to = from.add(1, 'month');
  const period = from.format('YYYY-MM');
  const subs = await prisma.subscription.findMany({ where: { status: 'ACTIVE' }, select: { advertiserId: true }, distinct: ['advertiserId'] });
  for (const s of subs) {
    const agg = await prisma.activityDaily.aggregate({ where: { advertiserId: s.advertiserId, date: { gte: from.toDate(), lt: to.toDate() } }, _sum: { scans: true, visitsPlaque: true, visitsShare: true, visitsDirect: true } });
    const clicks = await prisma.contactClick.count({ where: { advertiserId: s.advertiserId, at: { gte: from.toDate(), lt: to.toDate() }, isBot: false } });
    const v = agg._sum;
    await notify('monthly_report', await recipientForAdvertiser(s.advertiserId), {
      period, scans: v.scans ?? 0, visits: (v.visitsPlaque ?? 0) + (v.visitsShare ?? 0) + (v.visitsDirect ?? 0), clicks,
    }, { dedupeKey: `monthly-report-${s.advertiserId}-${period}` });
  }
  return subs.length;
}
