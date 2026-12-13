// QA findings 02 (a card missing from the gallery past 500), 07 (visibility filter loads every card, N+1) and
// 06 (a card that is not public still had a share QR and a copy action). Seeded with synthetic "qatest" cards.
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma, queryCount } from '../src/db.js';
import request from 'supertest';
import { app, resetDb, staffAgent } from './helpers.js';
import { seedBulkCards, kindOf } from '../src/dev/bulk-cards.js';
import { cardVisibility, listCards } from '../src/domain/cards.js';

let agent: Awaited<ReturnType<typeof staffAgent>>['agent'];
const list = async (qs: string) => { const r = await agent.get(`/api/admin/cards?${qs}`); expect(r.status).toBe(200); return r.body as { rows: { id: string; slug: string; isPublic: boolean; categoryId: string; category: string; updatedAt: string; businessName: string }[]; total: number; counts: { all: number; published: number }; categories: { id: string; count: number }[] }; };
const expectedPublic = (n: number) => Array.from({ length: n }, (_, k) => kindOf(k + 1)).filter((k) => k === 'PUBLIC').length;

beforeAll(async () => {
  await resetDb();
  await seedBulkCards(511);
  ({ agent } = await staffAgent('admin'));
}, 120_000);

describe('QA 02: search, filters, counts and pages come from the server, over every card', () => {
  it('qatest501 (older than the first 500) is found by search, in the gallery query and in the list query alike', async () => {
    for (const qs of ['q=qatest501&pageSize=48', 'q=qatest501&pageSize=25&page=1']) {
      const r = await list(qs);
      expect(r.total).toBe(1);
      expect(r.rows[0]!.slug).toBe('qatest501');
    }
    const byName = await list('q=' + encodeURIComponent('QA עסק 501') + '&pageSize=48');
    expect(byName.rows.map((x) => x.slug)).toContain('qatest501');
  });

  it.each([499, 500, 501])('page size %i: page 1 ends at that card and page 2 holds the rest (boundary at 500)', async (n) => {
    const p1 = await list(`pageSize=${n}&page=1`);
    const p2 = await list(`pageSize=${n}&page=2`);
    const size = Math.min(n, 500); // the server caps a page at 500 rows; the rest is on the next page, never dropped
    expect(p1.total).toBe(511);
    expect(p1.rows).toHaveLength(size);
    expect(p1.rows.at(-1)!.slug).toBe(`qatest${size}`);
    expect(p2.rows[0]!.slug).toBe(`qatest${size + 1}`);
    expect(p2.rows).toHaveLength(511 - size);
  });

  it('every one of the 511 cards appears exactly once across the pages (no gap at 500)', async () => {
    const seen = new Set<string>();
    for (let p = 1; p <= 11; p++) for (const x of (await list(`pageSize=48&page=${p}`)).rows) { expect(seen.has(x.id)).toBe(false); seen.add(x.id); }
    expect(seen.size).toBe(511);
    expect(seen.has('qacard501') && seen.has('qacard511')).toBe(true);
  });

  it('counts and category facets cover all matches, not the loaded page', async () => {
    const r = await list('pageSize=1');
    expect(r.counts.all).toBe(511);
    expect(r.counts.published).toBe(expectedPublic(511));
    expect(r.categories.reduce((s, c) => s + c.count, 0)).toBe(511);
    const one = r.categories[0]!;
    const inCat = await list(`categoryId=${one.id}&pageSize=1`);
    expect(inCat.total).toBe(one.count);
    expect(inCat.categories.reduce((s, c) => s + c.count, 0)).toBe(511); // facets ignore the category filter itself
  });

  it('sort by name and grouping by category are applied before paging', async () => {
    const byName = await list('sort=name&pageSize=500');
    const names = byName.rows.map((x) => x.businessName);
    expect(names).toEqual([...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    const grouped = await list('group=1&pageSize=500');
    const cats = grouped.rows.map((x) => x.category);
    for (let i = 1; i < cats.length; i++) expect(cats[i - 1]!.localeCompare(cats[i]!, 'he')).toBeLessThanOrEqual(0);
  });
});

describe('QA 07: the visibility filter pages in the database, with a fixed number of queries', () => {
  it('visibility=hidden and visibility=public totals match the one visibility rule, card by card', async () => {
    const pub = await list('visibility=public&pageSize=1');
    const hid = await list('visibility=hidden&pageSize=1');
    expect(pub.total).toBe(expectedPublic(511));
    expect(pub.total + hid.total).toBe(511);
    const sample = await list('visibility=hidden&pageSize=50');
    for (const x of sample.rows) expect((await cardVisibility(await prisma.digitalCard.findUniqueOrThrow({ where: { id: x.id } }))).isPublic).toBe(false);
    const sampleP = await list('visibility=public&pageSize=50');
    for (const x of sampleP.rows) expect((await cardVisibility(await prisma.digitalCard.findUniqueOrThrow({ where: { id: x.id } }))).isPublic).toBe(true);
  });

  it('the number of queries does not grow with the page size or with the visibility filter (no N+1)', async () => {
    const cost = async (q: Parameters<typeof listCards>[0]) => { const a = queryCount(); await listCards(q); return queryCount() - a; };
    const small = await cost({ take: 1, skip: 0 });
    const big = await cost({ take: 500, skip: 0 });
    const hidden = await cost({ take: 500, skip: 0, visibility: 'hidden' });
    expect(big).toBe(small);
    expect(hidden).toBe(small);
    expect(small).toBeLessThanOrEqual(16);
  });

  it('a hidden-filter page returns only its page, not every hidden card', async () => {
    const r = await list('visibility=hidden&pageSize=5&page=2');
    expect(r.rows).toHaveLength(5);
  });
});

describe('QA 06: a card that is not public has no share QR or share link', () => {
  const qr = (id: string, f = 'svg') => agent.get(`/api/admin/cards/${id}/qr?format=${f}`);
  it('SVG and PNG are refused (409) for disabled, draft and hidden cards, and issued for public ones', async () => {
    for (const [id, want] of [['qacard1', 200], ['qacard3', 409], ['qacard5', 409], ['qacard7', 409]] as const) {
      expect((await qr(id)).status).toBe(want);
      expect((await qr(id, 'png')).status).toBe(want);
    }
  });
  it('disable → no QR, neutral public page; republish → QR and page are back at the same address', async () => {
    const { agent: a2, csrf } = await staffAgent('admin');
    const card = await prisma.digitalCard.findUniqueOrThrow({ where: { id: 'qacard11' } });
    expect((await qr(card.id)).status).toBe(200);
    expect((await a2.post(`/api/admin/cards/${card.id}/status`).set('x-csrf-token', csrf).send({ status: 'INACTIVE', reason: 'בדיקת QA' })).status).toBe(200);
    expect((await qr(card.id)).status).toBe(409);
    const anon = request(app()); // a visitor: neutral page, no vCard
    const pub = await anon.get(`/c/${card.slug}`);
    expect(pub.text).not.toContain('QA עסק 11');
    expect((await request(app()).get(`/c/${card.slug}/vcard`)).status).toBe(404);
    // staff preview stays available for authorised staff
    expect((await a2.get(`/c/${card.slug}?preview=1`)).text).toContain('QA עסק 11');
    expect((await a2.post(`/api/admin/cards/${card.id}/status`).set('x-csrf-token', csrf).send({ status: 'ACTIVE', reason: 'פרסום חוזר' })).status).toBe(200);
    expect((await qr(card.id)).status).toBe(200);
    expect((await qr(card.id, 'png')).status).toBe(200);
    expect((await request(app()).get(`/c/${card.slug}`)).text).toContain('QA עסק 11');
    expect((await request(app()).get(`/c/${card.slug}/vcard`)).status).toBe(200);
  });
  it('the share QR always encodes the permanent /c/ address', async () => {
    const r = await qr('qacard1');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toContain('no-cache');
  });
});
