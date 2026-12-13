// Activity events: Scan Events / Card Visits / Contact Clicks — recorded asynchronously, with dedup window
// and bot / link-preview filtering (spec p.17, p.82). Metrics are "scans / visits / clicks", never "leads".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { hashIp } from '../lib/crypto.js';
import { logger } from '../lib/logger.js';
import { getSetting } from '../lib/settings.js';

const BOT_RE = /(bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|twitterbot|linkedinbot|skypeuripreview|discord|slack|curl|wget|python-requests|headless|lighthouse)/i;
export const isBot = (ua: string | undefined) => !ua || BOT_RE.test(ua);

const lastSeen = new Map<string, number>();
const DEDUP_MAX = 200_000; // ~20 MB worst case; beyond it the oldest visitors are forgotten first
async function dup(key: string): Promise<boolean> {
  const win = ((await getSetting('analytics.dedupWindowMinutes')) as number) * 60_000;
  const now = Date.now();
  const prev = lastSeen.get(key);
  // Map keeps insertion order: re-inserting moves the key to the end, so the oldest entries are always first.
  // Eviction is therefore O(1) amortised (a full sweep per request would collapse under many distinct visitors).
  lastSeen.delete(key);
  lastSeen.set(key, now);
  if (lastSeen.size > DEDUP_MAX) {
    for (const [k, t] of lastSeen) {
      if (lastSeen.size <= DEDUP_MAX * 0.9 && now - t <= win) break;
      lastSeen.delete(k);
    }
  }
  return prev !== undefined && now - prev < win;
}

type ScanRow = {
  at: Date; plaqueId: string | null; plaqueCode: string | null; assignmentId: string | null; hostId: string | null;
  advertiserId: string | null; type: string; ipHash: string; userAgent: string; isBot: boolean; isDuplicate: boolean;
};
type VisitRow = { at: Date; cardId: string; advertiserId: string; source: string; referrer: string | null; ipHash: string; userAgent: string; isBot: boolean; isDuplicate: boolean };
type ClickRow = { at: Date; cardId: string; advertiserId: string; channel: string; source: string; isBot: boolean };
type Batch = { s: ScanRow[]; v: VisitRow[]; c: ClickRow[] };

// ── Reliability model ───────────────────────────────────────────────────────────────────────────────────────────
// Scans, visits and clicks are buffered in memory and written in batches, one batch at a time (never starving the
// pool the redirect needs). If a write fails (database down, connection lost) the batch is appended to an on-disk
// spool (JSON lines) instead of being dropped; a retry loop with exponential backoff replays the spool, and it is also
// replayed at start-up, so events survive both a database outage and a process restart during that outage.
// Memory is bounded: past MAX_BUFFER events a flush starts at once; past HARD_CAP the buffer spills to disk directly.
// The disk spool is bounded too (SPOOL_MAX_BYTES); beyond it new events are counted as dropped and logged.
// Dedup across several server instances is settled in the database (settleDuplicates) before aggregates are counted.
let buf: Batch = { s: [], v: [], c: [] };
let flushTimer: NodeJS.Timeout | null = null;
let aggTimer: NodeJS.Timeout | null = null;
let retryTimer: NodeJS.Timeout | null = null;
const dirty = new Set<string>(); // "<advertiserId>|<YYYY-MM-DD>"
let chain: Promise<void> = Promise.resolve();
const AGG_INTERVAL_MS = 5_000;
const MAX_BUFFER = 5_000;
const HARD_CAP = 50_000;
// One spool per database: a server must never replay another database's events (e.g. a test run into the demo).
// In containers EVENT_SPOOL_DIR points at the persistent data volume so a spool survives container replacement.
const SPOOL_DIR = process.env.EVENT_SPOOL_DIR
  ? path.join(process.env.EVENT_SPOOL_DIR, config.dbName || 'default')
  : path.join(os.tmpdir(), 'trustmatch-event-spool', config.dbName || 'default');
export const spoolDir = () => SPOOL_DIR;
const SPOOL_MAX_BYTES = Number(process.env.EVENT_SPOOL_MAX_BYTES ?? 200 * 1024 * 1024);
let retryDelay = 1_000;
export const eventStats = { written: 0, spooled: 0, replayed: 0, dropped: 0, failures: 0 };
const size = (b: Batch) => b.s.length + b.v.length + b.c.length;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/** Runs DB work strictly one batch at a time. */
const serial = (fn: () => Promise<void>) => (chain = chain.then(fn, fn).catch((e) => logger.error(e, 'event pipeline step failed')));

function scheduleFlush() {
  if (size(buf) >= HARD_CAP) { const b = buf; buf = { s: [], v: [], c: [] }; spool(b); scheduleRetry(); return; }
  if (size(buf) >= MAX_BUFFER) { if (flushTimer) clearTimeout(flushTimer); flushTimer = null; void serial(writeBatch); return; }
  if (flushTimer) return;
  flushTimer = setTimeout(() => { flushTimer = null; void serial(writeBatch); }, 300);
  flushTimer.unref?.();
}
function scheduleAggregates() {
  if (aggTimer) return;
  aggTimer = setTimeout(() => { aggTimer = null; void serial(refreshDirty); }, AGG_INTERVAL_MS);
  aggTimer.unref?.();
}
function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => { retryTimer = null; void serial(replaySpool); }, retryDelay);
  retryTimer.unref?.();
  retryDelay = Math.min(retryDelay * 2, 60_000);
}

async function insert(b: Batch) {
  if (b.s.length) await prisma.scanEvent.createMany({ data: b.s });
  if (b.v.length) await prisma.cardVisit.createMany({ data: b.v });
  if (b.c.length) await prisma.contactClick.createMany({ data: b.c });
  for (const x of [...b.s, ...b.v, ...b.c]) if (x.advertiserId) dirty.add(`${x.advertiserId}|${dayKey(new Date(x.at))}`);
}

async function writeBatch() {
  const b = buf;
  buf = { s: [], v: [], c: [] };
  if (!size(b)) return;
  try {
    await insert(b);
    eventStats.written += size(b);
    retryDelay = 1_000;
  } catch (e) {
    eventStats.failures++;
    logger.error(e, 'event write failed; spooling to disk for retry');
    spool(b);
    scheduleRetry();
    return;
  }
  if (dirty.size) scheduleAggregates();
}

function spool(b: Batch) {
  try {
    fs.mkdirSync(SPOOL_DIR, { recursive: true, mode: 0o700 });
    const used = fs.readdirSync(SPOOL_DIR).reduce((n, f) => n + fs.statSync(path.join(SPOOL_DIR, f)).size, 0);
    if (used > SPOOL_MAX_BYTES) { eventStats.dropped += size(b); logger.error({ dropped: size(b) }, 'event spool full; events dropped'); return; }
    fs.appendFileSync(path.join(SPOOL_DIR, `events-${process.pid}.jsonl`), JSON.stringify(b) + '\n', { mode: 0o600 });
    eventStats.spooled += size(b);
  } catch (e) {
    eventStats.dropped += size(b);
    logger.error(e, 'event spool write failed; events dropped');
  }
}

/** Writes spooled batches to the database (oldest file first). A file is removed only after all its batches are stored. */
export async function replaySpool() {
  let files: string[] = [];
  try { files = fs.readdirSync(SPOOL_DIR).filter((f) => f.endsWith('.jsonl')).sort(); } catch { return; }
  for (const f of files) {
    const full = path.join(SPOOL_DIR, f);
    const work = `${full}.replaying-${process.pid}`;
    try { fs.renameSync(full, work); } catch { continue; } // another instance took it
    const lines = fs.readFileSync(work, 'utf8').split('\n').filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      let b: Batch;
      try {
        const raw = JSON.parse(lines[i]!) as Batch;
        const at = <T extends { at: Date | string }>(r: T) => ({ ...r, at: new Date(r.at) });
        b = { s: (raw.s ?? []).map(at), v: (raw.v ?? []).map(at), c: (raw.c ?? []).map(at) };
      } catch { continue; } // a torn last line after a crash is skipped
      try {
        await insert(b);
        eventStats.replayed += size(b);
      } catch (e) {
        // still failing: keep the rest for the next attempt
        fs.appendFileSync(full, lines.slice(i).join('\n') + '\n', { mode: 0o600 });
        fs.rmSync(work, { force: true });
        logger.warn(e, 'event spool replay failed; will retry');
        scheduleRetry();
        return;
      }
    }
    fs.rmSync(work, { force: true });
  }
  // leftovers from a crashed replay of this or another process
  for (const f of (() => { try { return fs.readdirSync(SPOOL_DIR); } catch { return []; } })()) {
    if (/\.replaying-\d+$/.test(f) && !f.endsWith(`-${process.pid}`)) { try { fs.renameSync(path.join(SPOOL_DIR, f), path.join(SPOOL_DIR, f.replace(/\.replaying-\d+$/, '.recovered.jsonl'))); } catch { /* taken */ } }
  }
  retryDelay = 1_000;
  if (dirty.size) scheduleAggregates();
}

async function refreshDirty() {
  const keys = [...dirty];
  dirty.clear();
  for (const k of keys) {
    const [adv, day] = k.split('|') as [string, string];
    try { await refreshDailyAggregate(adv, new Date(`${day}T00:00:00Z`)); }
    catch (e) { dirty.add(k); logger.error(e, 'aggregate refresh failed; will retry'); scheduleAggregates(); }
  }
}

/** Writes every buffered and spooled event and refreshes the affected daily aggregates now (shutdown, tests, reports). */
export async function flushEvents() {
  // Registrations still between the request and the buffer (awaiting the dedup check) are waited for first, so a scan
  // that was answered before the flush is always part of it (QA 05). New ones that start meanwhile are waited for too.
  while (inFlight.size) await Promise.allSettled([...inFlight]);
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  if (aggTimer) { clearTimeout(aggTimer); aggTimer = null; }
  await serial(async () => { await writeBatch(); await replaySpool(); await refreshDirty(); });
}
/** Start-up: anything left in the spool by an earlier run (crash during a database outage) is written now. */
export const recoverSpooledEvents = () => serial(replaySpool);

// Registrations that started but have not reached the buffer yet (flushEvents and shutdown wait for them).
const inFlight = new Set<Promise<void>>();
function track(p: Promise<void>): Promise<void> {
  inFlight.add(p);
  void p.finally(() => inFlight.delete(p)).catch(() => undefined);
  return p;
}
export const pendingRegistrations = () => inFlight.size;

export function recordScan(e: Omit<ScanRow, 'at' | 'ipHash' | 'userAgent' | 'isBot' | 'isDuplicate'>, ip: string, ua: string | undefined) {
  return track(recordScanNow(e, ip, ua));
}
export function recordVisit(e: { cardId: string; advertiserId: string; source: string; referrer: string | null }, ip: string, ua: string | undefined) {
  return track(recordVisitNow(e, ip, ua));
}

async function recordScanNow(e: Omit<ScanRow, 'at' | 'ipHash' | 'userAgent' | 'isBot' | 'isDuplicate'>, ip: string, ua: string | undefined) {
  const ipHash = hashIp(ip);
  const bot = isBot(ua);
  const isDuplicate = bot ? false : await dup(`s:${ipHash}:${e.plaqueCode}`);
  buf.s.push({ ...e, at: new Date(), ipHash, userAgent: (ua ?? '').slice(0, 300), isBot: bot, isDuplicate });
  scheduleFlush();
}

async function recordVisitNow(e: { cardId: string; advertiserId: string; source: string; referrer: string | null }, ip: string, ua: string | undefined) {
  const ipHash = hashIp(ip);
  const bot = isBot(ua);
  const isDuplicate = bot ? false : await dup(`v:${ipHash}:${e.cardId}:${e.source}`);
  buf.v.push({ ...e, at: new Date(), ipHash, userAgent: (ua ?? '').slice(0, 300), isBot: bot, isDuplicate });
  scheduleFlush();
}

/** Clicks go through the same buffer: a database hiccup never breaks the visitor's call / WhatsApp / vCard action. */
export async function recordClick(e: { cardId: string; advertiserId: string; channel: string; source: string }, ua: string | undefined) {
  buf.c.push({ ...e, at: new Date(), isBot: isBot(ua) });
  scheduleFlush();
}

/**
 * Settles duplicate flags in the database for one advertiser and day, so the dedup window holds across several
 * server instances (each instance only sees its own visitors in memory). A hit is a duplicate when the same visitor
 * (ip hash) hit the same plaque / card+source less than the window before – the same sliding rule as in memory.
 */
export async function settleDuplicates(advertiserId: string, start: Date, end: Date) {
  const mins = (await getSetting('analytics.dedupWindowMinutes')) as number;
  await prisma.$executeRaw`
    WITH o AS (
      SELECT id, at, LAG(at) OVER (PARTITION BY "ipHash", "plaqueCode" ORDER BY at, id) AS prev
      FROM "ScanEvent" WHERE "advertiserId" = ${advertiserId} AND "isBot" = false AND "ipHash" IS NOT NULL
        AND at >= ${start}::timestamp - make_interval(mins => ${mins}::int) AND at < ${end})
    UPDATE "ScanEvent" s SET "isDuplicate" = (o.prev IS NOT NULL AND o.at - o.prev < make_interval(mins => ${mins}::int))
    FROM o WHERE s.id = o.id AND s.at >= ${start} AND s."isDuplicate" IS DISTINCT FROM (o.prev IS NOT NULL AND o.at - o.prev < make_interval(mins => ${mins}::int))`;
  await prisma.$executeRaw`
    WITH o AS (
      SELECT id, at, LAG(at) OVER (PARTITION BY "ipHash", "cardId", source ORDER BY at, id) AS prev
      FROM "CardVisit" WHERE "advertiserId" = ${advertiserId} AND "isBot" = false AND "ipHash" IS NOT NULL
        AND at >= ${start}::timestamp - make_interval(mins => ${mins}::int) AND at < ${end})
    UPDATE "CardVisit" v SET "isDuplicate" = (o.prev IS NOT NULL AND o.at - o.prev < make_interval(mins => ${mins}::int))
    FROM o WHERE v.id = o.id AND v.at >= ${start} AND v."isDuplicate" IS DISTINCT FROM (o.prev IS NOT NULL AND o.at - o.prev < make_interval(mins => ${mins}::int))`;
}

/** Rebuild one advertiser's aggregate row for a UTC day from raw events (idempotent). */
export async function refreshDailyAggregate(advertiserId: string, day: Date) {
  const start = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
  const end = new Date(start.getTime() + 86400_000);
  await settleDuplicates(advertiserId, start, end);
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
