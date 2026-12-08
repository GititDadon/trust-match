// Activity events: Scan Events / Card Visits / Contact Clicks — recorded asynchronously, with dedup window
// and bot / link-preview filtering (spec p.17, p.82). Metrics are "scans / visits / clicks", never "leads".
import { prisma } from '../db.js';
import { hashIp } from '../lib/crypto.js';
import { logger } from '../lib/logger.js';
import { getSetting } from '../lib/settings.js';

const BOT_RE = /(bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|twitterbot|linkedinbot|skypeuripreview|discord|slack|curl|wget|python-requests|headless|lighthouse)/i;
export const isBot = (ua: string | undefined) => !ua || BOT_RE.test(ua);

const lastSeen = new Map<string, number>();
async function dup(key: string): Promise<boolean> {
  const win = ((await getSetting('analytics.dedupWindowMinutes')) as number) * 60_000;
  const now = Date.now();
  const prev = lastSeen.get(key);
  lastSeen.set(key, now);
  if (lastSeen.size > 50_000) {
    for (const [k, t] of lastSeen) if (now - t > win) lastSeen.delete(k);
  }
  return prev !== undefined && now - prev < win;
}

type ScanRow = {
  at: Date; plaqueId: string | null; plaqueCode: string | null; assignmentId: string | null; hostId: string | null;
  advertiserId: string | null; type: string; ipHash: string; userAgent: string; isBot: boolean; isDuplicate: boolean;
};
type VisitRow = { at: Date; cardId: string; advertiserId: string; source: string; referrer: string | null; ipHash: string; userAgent: string; isBot: boolean; isDuplicate: boolean };

let scanBuf: ScanRow[] = [];
let visitBuf: VisitRow[] = [];
let flushTimer: NodeJS.Timeout | null = null;

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushEvents().catch((e) => logger.error(e, 'event flush failed'));
  }, 300);
}

export async function flushEvents() {
  const s = scanBuf;
  const v = visitBuf;
  scanBuf = [];
  visitBuf = [];
  if (s.length) await prisma.scanEvent.createMany({ data: s });
  if (v.length) await prisma.cardVisit.createMany({ data: v });
  const touched = new Set([...s.map((x) => x.advertiserId), ...v.map((x) => x.advertiserId)].filter(Boolean) as string[]);
  for (const adv of touched) await refreshDailyAggregate(adv, new Date());
}

export async function recordScan(e: Omit<ScanRow, 'at' | 'ipHash' | 'userAgent' | 'isBot' | 'isDuplicate'>, ip: string, ua: string | undefined) {
  const ipHash = hashIp(ip);
  const bot = isBot(ua);
  const isDuplicate = bot ? false : await dup(`s:${ipHash}:${e.plaqueCode}`);
  scanBuf.push({ ...e, at: new Date(), ipHash, userAgent: (ua ?? '').slice(0, 300), isBot: bot, isDuplicate });
  scheduleFlush();
}

export async function recordVisit(e: { cardId: string; advertiserId: string; source: string; referrer: string | null }, ip: string, ua: string | undefined) {
  const ipHash = hashIp(ip);
  const bot = isBot(ua);
  const isDuplicate = bot ? false : await dup(`v:${ipHash}:${e.cardId}:${e.source}`);
  visitBuf.push({ ...e, at: new Date(), ipHash, userAgent: (ua ?? '').slice(0, 300), isBot: bot, isDuplicate });
  scheduleFlush();
}

export async function recordClick(e: { cardId: string; advertiserId: string; channel: string; source: string }, ua: string | undefined) {
  await prisma.contactClick.create({ data: { ...e, isBot: isBot(ua) } });
  await refreshDailyAggregate(e.advertiserId, new Date());
}

/** Rebuild one advertiser's aggregate row for a UTC day from raw events (idempotent). */
export async function refreshDailyAggregate(advertiserId: string, day: Date) {
  const start = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
  const end = new Date(start.getTime() + 86400_000);
  const where = { advertiserId, at: { gte: start, lt: end }, isBot: false };
  const [scans, visits, clicks] = await Promise.all([
    prisma.scanEvent.count({ where: { ...where, isDuplicate: false, type: { in: ['REDIRECT_WHATSAPP', 'REDIRECT_CARD', 'OVERRIDE'] } } }),
    prisma.cardVisit.groupBy({ by: ['source'], where: { ...where, isDuplicate: false }, _count: true }),
    prisma.contactClick.groupBy({ by: ['channel'], where, _count: true }),
  ]);
  const vc = (src: string) => visits.find((x) => x.source === src)?._count ?? 0;
  const clickObj = Object.fromEntries(clicks.map((c) => [c.channel, c._count]));
  await prisma.activityDaily.upsert({
    where: { date_advertiserId: { date: start, advertiserId } },
    create: { date: start, advertiserId, scans, visitsPlaque: vc('PLAQUE'), visitsShare: vc('SHARE'), visitsDirect: vc('DIRECT'), clicks: clickObj },
    update: { scans, visitsPlaque: vc('PLAQUE'), visitsShare: vc('SHARE'), visitsDirect: vc('DIRECT'), clicks: clickObj },
  });
}
