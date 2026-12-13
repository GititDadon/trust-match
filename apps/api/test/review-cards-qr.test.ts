// Regression tests for the independent review, findings 1–4: card preview sessions, one shared card-access rule
// (page, vCard, click tracking, QR), image ownership, and QR cache invalidation / listener reconnect / size limit.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import pg from 'pg';
import { prisma } from '../src/db.js';
import { resetDb, stock, actors, activeHost, app, staffAgent } from './helpers.js';
import { hostResponds, payJoinFee, installForAdvertiser, registerAdvertiser } from '../src/dev/scenario.js';
import { approveCard, draftView } from '../src/domain/registration.js';
import { cardDataSchema, setCardStatus, updateCard } from '../src/domain/cards.js';
import { freezeSubscription, reactivateSubscription } from '../src/domain/subscriptions.js';
import { flushEvents } from '../src/domain/events.js';
import { magicLinkFor } from '../src/auth/magic.js';
import { resolvePlaque, routeCacheStats, routeListenerPid, setRouteCacheMax, startRouteListener, stopRouteListener } from '../src/domain/routing.js';
import { DEMO_DOMAIN, DEMO_PASSWORD } from '../prisma/seed.js';

let joinCode: string;
const adv: Record<string, { id: string; slug?: string; token: string }> = {};
const A = () => actors();
const byPhone = (p: string) => prisma.advertiser.findUniqueOrThrow({ where: { phone: p }, include: { card: true } });

async function advertiserAgent(advertiserId: string) {
  const agent = request.agent(app());
  await agent.get(new URL(await magicLinkFor({ advertiserId })).pathname);
  const me = await agent.get('/api/auth/me');
  return { agent, csrf: me.body.csrf as string };
}
async function plaqueCode(advertiserId: string) {
  const a = await prisma.plaqueAssignment.findFirstOrThrow({ where: { advertiserId, endedAt: null }, include: { plaque: true } });
  return a.plaque.code;
}
async function register(key: string, phone: string, plan: 'PLUS' | 'BASIC', opts: { install?: boolean } = {}) {
  const token = await registerAdvertiser({ joinCode, category: 'משפטים', plan, fullName: `בעלים ${key}`, businessName: `עסק ${key}`, phone });
  if (opts.install) {
    await hostResponds(token, 'APPROVE');
    await payJoinFee(token);
    const a = await A();
    const r = await byPhone(`+972${phone.slice(1)}`);
    await installForAdvertiser(r.id, a.installer, a.admin);
  }
  const r = await byPhone(`+972${phone.slice(1)}`);
  adv[key] = { id: r.id, slug: r.card?.slug, token };
}

beforeAll(async () => {
  await resetDb();
  await stock('משפטים', 8);
  joinCode = (await activeHost()).joinCode;
  await startRouteListener();
  await register('live', '0500000861', 'PLUS', { install: true });
  await register('pending', '0500000862', 'PLUS');
  await register('other', '0500000863', 'PLUS', { install: true });
  await register('basic', '0500000864', 'BASIC', { install: true });
}, 120_000);
afterAll(async () => { setRouteCacheMax(50_000); await stopRouteListener(); });

describe('finding 2 – private preview loads the session', () => {
  it('the owner sees an unpublished card with ?preview=1; strangers, other advertisers and staff without 2FA do not', async () => {
    const slug = adv.pending!.slug!;
    expect((await request(app()).get(`/c/${slug}?preview=1`)).status).toBe(404);
    const owner = await advertiserAgent(adv.pending!.id);
    const own = await owner.agent.get(`/c/${slug}?preview=1`);
    expect(own.status).toBe(200);
    expect(own.text).toContain('תצוגה מקדימה פרטית');
    expect(own.headers['cache-control']).toContain('no-store');
    expect(own.headers['x-robots-tag']).toBe('noindex');
    const other = await advertiserAgent(adv.other!.id);
    expect((await other.agent.get(`/c/${slug}?preview=1`)).status).toBe(404);
    const staff = await staffAgent('admin');
    const st = await staff.agent.get(`/c/${slug}?preview=1`);
    expect(st.status).toBe(200);
    expect(st.text).toContain('עסק pending');
    const half = request.agent(app()); // password only, 2FA not completed
    await half.post('/api/auth/staff/login').send({ email: `admin@${DEMO_DOMAIN}`, password: DEMO_PASSWORD });
    expect((await half.get(`/c/${slug}?preview=1`)).status).toBe(404);
  });
  it('a preview never counts as a visit', async () => {
    const owner = await advertiserAgent(adv.live!.id);
    await flushEvents();
    const before = await prisma.cardVisit.count({ where: { advertiserId: adv.live!.id } });
    await owner.agent.get(`/c/${adv.live!.slug}?preview=1`);
    await flushEvents();
    expect(await prisma.cardVisit.count({ where: { advertiserId: adv.live!.id } })).toBe(before);
  });
});

describe('finding 3 – one access rule for page, vCard, clicks and QR', () => {
  it('vCard of an unpublished card: 404 for the public, available to its owner', async () => {
    expect((await request(app()).get(`/c/${adv.pending!.slug}/vcard`)).status).toBe(404);
    const owner = await advertiserAgent(adv.pending!.id);
    const r = await owner.agent.get(`/c/${adv.pending!.slug}/vcard`);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/vcard');
    expect((await request(app()).get(`/c/${adv.live!.slug}/vcard`)).status).toBe(200);
  });
  it('clicks on a hidden card are not counted', async () => {
    await flushEvents();
    const before = await prisma.contactClick.count({ where: { advertiserId: adv.pending!.id } });
    expect((await request(app()).post(`/api/c/${adv.pending!.slug}/click`).send({ channel: 'WHATSAPP', source: 'SHARE' })).status).toBe(204);
    await flushEvents();
    expect(await prisma.contactClick.count({ where: { advertiserId: adv.pending!.id } })).toBe(before);
  });
  it('frozen subscription: page, vCard and QR all hide the card; reactivation brings all three back', async () => {
    const a = await A();
    const sub = await prisma.subscription.findFirstOrThrow({ where: { advertiserId: adv.live!.id, status: 'ACTIVE' } });
    const code = await plaqueCode(adv.live!.id);
    expect((await resolvePlaque(code)).kind).toBe('redirect');
    await freezeSubscription(sub.id, a.admin, 'בדיקת הקפאה');
    expect((await request(app()).get(`/c/${adv.live!.slug}`)).text).not.toContain('עסק live');
    expect((await request(app()).get(`/c/${adv.live!.slug}/vcard`)).status).toBe(404);
    expect((await resolvePlaque(code)).kind).toBe('neutral');
    await reactivateSubscription(sub.id, a.admin);
    expect((await request(app()).get(`/c/${adv.live!.slug}`)).text).toContain('עסק live');
    const d = await resolvePlaque(code);
    expect(d.kind === 'redirect' && d.url).toMatch(new RegExp(`/c/${adv.live!.slug}\\?src=plaque$`));
  });
  it('a published card on a plan without a card (BASIC) is hidden, and its QR goes to WhatsApp', async () => {
    const card = await prisma.digitalCard.create({ data: { advertiserId: adv.basic!.id, slug: 'basic-legacy-card', template: 'CLASSIC', status: 'ACTIVE', data: { fullName: 'בעלים basic', businessName: 'עסק basic', services: [], phone: '+972500000864', whatsapp: '+972500000864', imageKind: 'ICON', aiSuggested: [] } } });
    const page = await request(app()).get(`/c/${card.slug}`);
    expect(page.text).not.toContain('עסק basic');
    const d = await resolvePlaque(await plaqueCode(adv.basic!.id));
    expect(d.kind === 'redirect' && d.scanType).toBe('REDIRECT_WHATSAPP');
  });
});

describe('finding 3 – image files belong to the card owner', () => {
  let ownFile: string;
  it('upload works for the owner', async () => {
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#0f766e' } }).png().toBuffer();
    const owner = await advertiserAgent(adv.live!.id);
    const r = await owner.agent.post('/api/me/card/image').set('x-csrf-token', owner.csrf).field('kind', 'LOGO').attach('file', png, 'logo.png');
    expect(r.status).toBe(200);
    ownFile = (await prisma.digitalCard.findUniqueOrThrow({ where: { advertiserId: adv.live!.id } })).data as any;
    ownFile = (ownFile as any).imageFileId;
    expect(ownFile).toBeTruthy();
  });
  it("another advertiser cannot put that file on their card through the editor", async () => {
    const other = await advertiserAgent(adv.other!.id);
    const cur = (await other.agent.get('/api/me/card')).body.card;
    const r = await other.agent.put('/api/me/card').set('x-csrf-token', other.csrf).send({ data: { ...cur.data, imageKind: 'LOGO', imageFileId: ownFile } });
    expect(r.status).toBe(200);
    const after = (await prisma.digitalCard.findUniqueOrThrow({ where: { advertiserId: adv.other!.id } })).data as any;
    expect(after.imageFileId ?? null).not.toBe(ownFile);
    expect((await request(app()).get(`/c/${adv.other!.slug}`)).text).not.toContain(ownFile);
  });
  it('the domain layer itself refuses a foreign file, whatever the route', async () => {
    const a = await A();
    const cur = (await prisma.digitalCard.findUniqueOrThrow({ where: { advertiserId: adv.other!.id } })).data as any;
    await expect(updateCard(adv.other!.id, { ...cur, imageKind: 'LOGO', imageFileId: ownFile }, undefined, a.admin, 'ADMIN')).rejects.toThrow(/אינו שייך/);
  });
  it("a registrant cannot smuggle another user's file id into the card step", async () => {
    const { startFromJoin, setCategory, setDetails, markPhoneVerified, setPlan, saveAnswers, generateCardDraft } = await import('../src/domain/registration.js');
    const { token } = await startFromJoin(joinCode, '127.0.0.1', 'test');
    await setCategory(token, (await prisma.category.findFirstOrThrow({ where: { name: 'משפטים' } })).id);
    await setDetails(token, { fullName: 'מבריח', businessName: 'עסק מבריח', phone: '0500000866', sameWhatsapp: true, contactConsent: true });
    await markPhoneVerified(token);
    await setPlan(token, (await prisma.plan.findUniqueOrThrow({ where: { code: 'PLUS' } })).id);
    await saveAnswers(token, { services: [], audience: [], area: 'מרכז', years: '3' });
    await generateCardDraft(token);
    const base = (await draftView(token)).card!;
    await approveCard(token, cardDataSchema.parse({ ...(base as Record<string, unknown>), imageKind: 'LOGO', imageFileId: ownFile }), 'CLASSIC');
    const d = await draftView(token);
    expect((d.card as any).imageFileId ?? null).toBeNull();
    expect((d.card as any).imageKind).toBe('ICON');
  });
});

describe('finding 1 – saving a card never fails just because none exists yet', () => {
  it('updateCard creates the missing card once (draft, permanent address), then versions it', async () => {
    const a = await A();
    await register('nocard', '0500000867', 'BASIC');
    const data = { fullName: 'בעלים nocard', businessName: 'עסק nocard', services: [], phone: '+972500000867', whatsapp: '+972500000867', imageKind: 'ICON' as const, aiSuggested: [] };
    const c1 = await updateCard(adv.nocard!.id, cardDataSchema.parse(data), undefined, a.admin, 'ADMIN');
    expect(c1.status).toBe('DRAFT');
    const c2 = await updateCard(adv.nocard!.id, cardDataSchema.parse({ ...data, description: 'עודכן' }), undefined, a.admin, 'ADMIN');
    expect(c2.slug).toBe(c1.slug);
    expect(await prisma.digitalCard.count({ where: { advertiserId: adv.nocard!.id } })).toBe(1);
  });
});

describe('finding 4 – QR cache', () => {
  it('a card status change reaches the QR at once, even with scans running during the change', async () => {
    const a = await A();
    const code = await plaqueCode(adv.other!.id);
    const card = await prisma.digitalCard.findUniqueOrThrow({ where: { advertiserId: adv.other!.id } });
    expect((await resolvePlaque(code)).scanType).toBe('REDIRECT_CARD');
    let stop = false;
    const storm = (async () => { while (!stop) { await Promise.all(Array.from({ length: 20 }, () => resolvePlaque(code))); await new Promise((r) => setImmediate(r)); } })();
    await setCardStatus(card.id, 'INACTIVE', a.admin, 'בדיקת מטמון');
    await new Promise((r) => setTimeout(r, 300)); // commit notification round-trip
    stop = true; await storm;
    expect((await resolvePlaque(code)).scanType).toBe('REDIRECT_WHATSAPP');
    stop = false;
    const storm2 = (async () => { while (!stop) { await Promise.all(Array.from({ length: 20 }, () => resolvePlaque(code))); await new Promise((r) => setImmediate(r)); } })();
    await setCardStatus(card.id, 'ACTIVE', a.admin, 'בדיקת מטמון');
    await new Promise((r) => setTimeout(r, 300));
    stop = true; await storm2;
    expect((await resolvePlaque(code)).scanType).toBe('REDIRECT_CARD');
  });
  it('the cache never grows past its limit', async () => {
    setRouteCacheMax(100);
    for (let i = 0; i < 250; i++) await resolvePlaque(`NOPE${i}`);
    expect(routeCacheStats().size).toBeLessThanOrEqual(100);
    setRouteCacheMax(50_000);
  });
  it('the LISTEN connection reconnects after the database drops it, and clears the cache on reconnect', async () => {
    expect(routeCacheStats().listenerUp).toBe(true);
    // A bystander listener on ANOTHER database of the same server (as a demo/preview server would hold) must survive.
    const other = new pg.Client({ connectionString: process.env.DATABASE_URL!.replace(/\/[^/?]+(\?|$)/, '/postgres$1') });
    await other.connect();
    await other.query('LISTEN route_changed');
    const otherPid = (other as unknown as { processID: number }).processID;
    const pid = routeListenerPid();
    expect(pid).toBeTruthy();
    expect(pid).not.toBe(otherPid);
    // Terminate exactly the connection this test owns: by PID, and only if it is on the test database.
    const killed = await prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM (SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE pid = $1 AND datname = current_database()) t`, pid);
    expect(killed[0]!.n).toBe(1);
    for (let i = 0; i < 50 && routeCacheStats().listenerUp; i++) await new Promise((r) => setTimeout(r, 100));
    expect(routeCacheStats().listenerUp).toBe(false);
    for (let i = 0; i < 100 && !routeCacheStats().listenerUp; i++) await new Promise((r) => setTimeout(r, 100));
    expect(routeCacheStats().listenerUp).toBe(true);
    expect(routeListenerPid()).not.toBe(pid);
    // The bystander is untouched: still connected and answering.
    const alive = await prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE pid = $1`, otherPid);
    expect(alive[0]!.n).toBe(1);
    expect((await other.query('SELECT 1 AS ok')).rows[0].ok).toBe(1);
    await other.end();
  }, 20_000);
});
