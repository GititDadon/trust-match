// Regression tests for the independent review, finding 6: activity events survive database failures and restarts,
// clicks never fail the visitor's action, and dedup + daily aggregates stay right with several server instances.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/db.js';
import { resetDb, stock, activeHost } from './helpers.js';
import { registerAdvertiser } from '../src/dev/scenario.js';
import { eventStats, flushEvents, recordClick, recordScan, recordVisit, refreshDailyAggregate, spoolDir } from '../src/domain/events.js';

const SPOOL = spoolDir();
let advId: string;
const today = () => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()));
const scan = (code: string, ip: string) => recordScan({ plaqueId: null, plaqueCode: code, assignmentId: null, hostId: null, advertiserId: advId, type: 'REDIRECT_WHATSAPP' }, ip, 'Mozilla/5.0 (iPhone)');

beforeAll(async () => {
  await resetDb();
  await stock('חשמל', 2);
  const h = await activeHost();
  await registerAdvertiser({ joinCode: h.joinCode, category: 'חשמל', plan: 'BASIC', fullName: 'אירועים', businessName: 'אירועים בע"מ', phone: '0500000781' });
  advId = (await prisma.advertiser.findUniqueOrThrow({ where: { phone: '+972500000781' } })).id;
});
afterEach(() => vi.restoreAllMocks());

describe('database failures never lose events', () => {
  it('a failed batch is spooled to disk and written on the next attempt', async () => {
    const before = await prisma.scanEvent.count({ where: { advertiserId: advId } });
    const spooled = eventStats.spooled;
    vi.spyOn(prisma.scanEvent, 'createMany').mockRejectedValueOnce(new Error('connection lost'));
    await scan('EVT1', '10.0.0.1');
    await scan('EVT2', '10.0.0.2');
    await scan('EVT3', '10.0.0.3');
    await flushEvents(); // write fails → spool; replay in the same flush succeeds
    expect(eventStats.spooled - spooled).toBeGreaterThanOrEqual(3); // plus any unrelated event still buffered (e.g. the join scan)
    expect(await prisma.scanEvent.count({ where: { advertiserId: advId } })).toBe(before + 3);
    expect(fs.readdirSync(SPOOL).filter((f) => f.endsWith('.jsonl') && f.includes(`-${process.pid}`))).toHaveLength(0);
  });
  it('a long outage keeps every event until the database is back', async () => {
    const before = await prisma.cardVisit.count({ where: { advertiserId: advId } });
    const spy = vi.spyOn(prisma.cardVisit, 'createMany').mockRejectedValue(new Error('database down'));
    for (let i = 0; i < 25; i++) await recordVisit({ cardId: 'card-evt', advertiserId: advId, source: 'SHARE', referrer: null }, `10.1.0.${i}`, 'Mozilla/5.0');
    await flushEvents();
    await flushEvents(); // replay fails too while down
    expect(await prisma.cardVisit.count({ where: { advertiserId: advId } })).toBe(before);
    spy.mockRestore();
    await flushEvents();
    expect(await prisma.cardVisit.count({ where: { advertiserId: advId } })).toBe(before + 25);
  });
  it('events spooled by a process that crashed are recovered at start-up', async () => {
    const before = await prisma.scanEvent.count({ where: { advertiserId: advId } });
    fs.mkdirSync(SPOOL, { recursive: true });
    const row = { at: new Date().toISOString(), plaqueId: null, plaqueCode: 'CRASH', assignmentId: null, hostId: null, advertiserId: advId, type: 'REDIRECT_WHATSAPP', ipHash: 'h-crash', userAgent: 'x', isBot: false, isDuplicate: false };
    fs.writeFileSync(path.join(SPOOL, 'events-999999.jsonl'), JSON.stringify({ s: [row], v: [], c: [] }) + '\n' + '{"s":[{"torn'); // last line torn by the crash
    await flushEvents();
    expect(await prisma.scanEvent.count({ where: { advertiserId: advId } })).toBe(before + 1);
    expect(fs.existsSync(path.join(SPOOL, 'events-999999.jsonl'))).toBe(false);
  });
  it('the spool is per database: another database\'s spooled events are never replayed here (QA 04)', async () => {
    expect(path.basename(SPOOL)).toBe('trustmatch_test');
    const other = path.join(path.dirname(SPOOL), 'trustmatch');
    fs.mkdirSync(other, { recursive: true });
    const before = await prisma.scanEvent.count();
    const row = { at: new Date().toISOString(), plaqueId: null, plaqueCode: 'FOREIGN', assignmentId: null, hostId: null, advertiserId: null, type: 'REDIRECT_WHATSAPP', ipHash: 'h-foreign', userAgent: 'x', isBot: false, isDuplicate: false };
    const f = path.join(other, 'events-888888.jsonl');
    fs.writeFileSync(f, JSON.stringify({ s: [row], v: [], c: [] }) + '\n');
    try {
      await flushEvents();
      expect(await prisma.scanEvent.count()).toBe(before);
      expect(fs.existsSync(f)).toBe(true); // left for its own database's server
    } finally { fs.rmSync(f, { force: true }); }
  });
  it('a click never throws back to the visitor, even when the database is down', async () => {
    const before = await prisma.contactClick.count({ where: { advertiserId: advId } });
    const spy = vi.spyOn(prisma.contactClick, 'createMany').mockRejectedValue(new Error('down'));
    await expect(recordClick({ cardId: 'card-evt', advertiserId: advId, channel: 'PHONE', source: 'CARD' }, 'Mozilla/5.0')).resolves.toBeUndefined();
    await flushEvents();
    spy.mockRestore();
    await flushEvents();
    expect(await prisma.contactClick.count({ where: { advertiserId: advId } })).toBe(before + 1);
  });
});

describe('dedup and aggregates across instances', () => {
  it('two instances that each saw one hit of the same visitor are counted once', async () => {
    const now = Date.now();
    // as written by two different servers: neither knew about the other's hit
    await prisma.scanEvent.createMany({ data: [
      { at: new Date(now - 60_000), plaqueCode: 'MULTI', advertiserId: advId, type: 'REDIRECT_WHATSAPP', ipHash: 'h-multi', userAgent: 'a', isBot: false, isDuplicate: false },
      { at: new Date(now - 30_000), plaqueCode: 'MULTI', advertiserId: advId, type: 'REDIRECT_WHATSAPP', ipHash: 'h-multi', userAgent: 'b', isBot: false, isDuplicate: false },
      { at: new Date(now - 20_000), plaqueCode: 'MULTI', advertiserId: advId, type: 'REDIRECT_WHATSAPP', ipHash: 'h-other', userAgent: 'c', isBot: false, isDuplicate: false },
    ] });
    await refreshDailyAggregate(advId, new Date());
    const rows = await prisma.scanEvent.findMany({ where: { plaqueCode: 'MULTI' }, orderBy: { at: 'asc' } });
    expect(rows.map((r) => r.isDuplicate)).toEqual([false, true, false]);
    const unique = await prisma.scanEvent.count({ where: { advertiserId: advId, isDuplicate: false, isBot: false, at: { gte: today() } } });
    const agg = await prisma.activityDaily.findUniqueOrThrow({ where: { date_advertiserId: { date: today(), advertiserId: advId } } });
    expect(agg.scans).toBe(unique);
  });
  it('aggregates are rebuilt from raw events, so refreshing twice gives the same numbers', async () => {
    await refreshDailyAggregate(advId, new Date());
    const a = await prisma.activityDaily.findUniqueOrThrow({ where: { date_advertiserId: { date: today(), advertiserId: advId } } });
    await refreshDailyAggregate(advId, new Date());
    const b = await prisma.activityDaily.findUniqueOrThrow({ where: { date_advertiserId: { date: today(), advertiserId: advId } } });
    expect({ ...b, updatedAt: null }).toEqual({ ...a, updatedAt: null });
  });
});
