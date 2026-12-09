// Acceptance: digital business card end to end — saved and linked on creation, permanent address, private preview,
// listed in the control center at once, published only when allowed, edits keep the address, QR → card, permissions.
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/db.js';
import { resetDb, stock, actors, activeHost, app, staffAgent } from './helpers.js';
import { hostResponds, payJoinFee, installForAdvertiser, registerAdvertiser } from '../src/dev/scenario.js';
import { startFromJoin, setCategory, setDetails, markPhoneVerified, setPlan, saveAnswers, generateCardDraft, approveCard, submitRegistration, draftView } from '../src/domain/registration.js';
import { cardDataSchema } from '../src/domain/cards.js';
import { cancelSubscription } from '../src/domain/subscriptions.js';
import { flushEvents } from '../src/domain/events.js';
import { magicLinkFor } from '../src/auth/magic.js';
import { sha256 } from '../src/lib/crypto.js';
import { setSetting } from '../src/lib/settings.js';

let joinCode: string;
let token: string;
let slug: string;
let advId: string;
const A = () => actors();

async function advertiserAgent(advertiserId: string) {
  const agent = request.agent(app());
  const r = await agent.get(new URL(await magicLinkFor({ advertiserId })).pathname);
  expect(r.status).toBe(302);
  const me = await agent.get('/api/auth/me');
  return { agent, csrf: me.body.csrf as string };
}

beforeAll(async () => {
  await resetDb();
  await stock('משפטים', 4);
  await stock('אינסטלציה', 2);
  joinCode = (await activeHost()).joinCode;
});

describe('creating a card during registration', () => {
  it('reserves a permanent public link as soon as the card is approved, and keeps it on re-approval', async () => {
    ({ token } = await startFromJoin(joinCode, '127.0.0.1', 'test'));
    const cat = await prisma.category.findFirstOrThrow({ where: { name: 'משפטים' } });
    await setCategory(token, cat.id);
    await setDetails(token, { fullName: 'עו"ד דנה כרטיס', businessName: 'כרטיס ושות׳', phone: '0500000851', sameWhatsapp: true, contactConsent: true });
    await markPhoneVerified(token);
    await setPlan(token, (await prisma.plan.findUniqueOrThrow({ where: { code: 'PLUS' } })).id);
    await saveAnswers(token, { services: ['חוזים'], audience: [], area: 'מרכז', years: '12' });
    await generateCardDraft(token);
    const d0 = await prisma.registrationDraft.findUniqueOrThrow({ where: { resumeTokenHash: sha256(token) } });
    const v1 = await approveCard(token, cardDataSchema.parse(d0.cardDraft), 'CLASSIC');
    expect(v1.cardSlug).toBeTruthy();
    expect(v1.cardUrl).toMatch(new RegExp(`/c/${v1.cardSlug}$`));
    const v2 = await approveCard(token, { ...cardDataSchema.parse(d0.cardDraft), description: 'משרד ותיק בתחום החוזים' }, 'WARM');
    expect(v2.cardSlug).toBe(v1.cardSlug); // double click / edit → same address, no duplicate
    slug = v1.cardSlug!;
  });

  it('shows the registrant a private preview, but nobody else', async () => {
    const own = await request(app()).get(`/c/${slug}?rt=${token}`);
    expect(own.status).toBe(200);
    expect(own.text).toContain('תצוגה מקדימה פרטית');
    expect(own.text).toContain('משרד ותיק בתחום החוזים');
    expect(own.headers['cache-control']).toContain('no-store');
    expect((await request(app()).get(`/c/${slug}`)).status).toBe(404);
    expect((await request(app()).get(`/c/${slug}?rt=wrong-token`)).status).toBe(404);
  });

  it('stores the card on the advertiser at submission, once, at the reserved address, unpublished', async () => {
    await submitRegistration(token);
    const adv = await prisma.advertiser.findUniqueOrThrow({ where: { phone: '+972500000851' }, include: { card: true } });
    advId = adv.id;
    expect(adv.card?.slug).toBe(slug);
    expect(adv.card?.status).toBe('DRAFT');
    expect(await prisma.digitalCard.count({ where: { advertiserId: adv.id } })).toBe(1);
    expect((await request(app()).get(`/c/${slug}`)).status).toBe(404); // not exposed before it is published
  });

  it('appears in the control center card list immediately', async () => {
    const { agent } = await staffAgent('admin');
    const r = await agent.get('/api/admin/cards').query({ q: 'כרטיס ושות' });
    expect(r.status).toBe(200);
    const row = r.body.rows.find((x: any) => x.slug === slug);
    expect(row).toMatchObject({ advertiserId: advId, isPublic: false, status: 'DRAFT', category: 'משפטים' });
    expect(row.url).toMatch(new RegExp(`/c/${slug}$`));
    const one = await agent.get(`/api/admin/cards/${row.id}`);
    expect(one.status).toBe(200);
    expect(one.body.visibilityReason).toMatch(/לאחר התקנת הגלופה/);
  });
});

describe('publication, QR and edits', () => {
  it('is published after installation and the plaque QR leads to it (scan vs share kept apart)', async () => {
    const a = await A();
    await hostResponds(token, 'APPROVE');
    await payJoinFee(token);
    const { drainJobs } = await import('../src/jobs/queue.js');
    await drainJobs(200);
    const draft = await draftView(token);
    expect(draft.cardSlug).toBe(slug);
    await installForAdvertiser(advId, a.installer, a.admin);
    const card = await prisma.digitalCard.findUniqueOrThrow({ where: { advertiserId: advId } });
    expect(card.status).toBe('ACTIVE');
    expect(card.slug).toBe(slug);

    const pub = await request(app()).get(`/c/${slug}`);
    expect(pub.status).toBe(200);
    expect(pub.text).toContain('כרטיס ושות׳');
    expect(pub.text).not.toContain('תצוגה מקדימה');

    const asg = await prisma.plaqueAssignment.findFirstOrThrow({ where: { advertiserId: advId, endedAt: null }, include: { plaque: true } });
    const scan = await request(app()).get(`/q/${asg.plaque.code}`);
    expect(scan.status).toBe(302);
    expect(scan.headers.location).toMatch(new RegExp(`/c/${slug}\\?src=plaque$`));

    await flushEvents();
    const before = await prisma.cardVisit.groupBy({ by: ['source'], where: { advertiserId: advId }, _count: true });
    await request(app()).get(`/c/${slug}?src=plaque`).set('X-Forwarded-For', '10.9.9.1');
    await request(app()).get(`/c/${slug}`).set('X-Forwarded-For', '10.9.9.2');
    await flushEvents();
    const after = await prisma.cardVisit.groupBy({ by: ['source'], where: { advertiserId: advId }, _count: true });
    const n = (g: typeof after, s: string) => g.find((x) => x.source === s)?._count ?? 0;
    expect(n(after, 'PLAQUE')).toBe(n(before, 'PLAQUE') + 1);
    expect(n(after, 'SHARE')).toBe(n(before, 'SHARE') + 1);
  });

  it('shows only filled-in fields and valid buttons', async () => {
    const pub = await request(app()).get(`/c/${slug}`);
    expect(pub.text).toContain('data-ch="WHATSAPP"');
    expect(pub.text).toContain('data-ch="PHONE"');
    expect(pub.text).not.toContain('data-ch="WEBSITE"');
    expect(pub.text).not.toContain('data-ch="FACEBOOK"');
    expect(pub.text).not.toMatch(/href="(undefined|null|)"/);
  });

  it('advertiser edits update the public card while the address stays the same', async () => {
    const { agent, csrf } = await advertiserAgent(advId);
    const cur = await agent.get('/api/me/card');
    expect(cur.status).toBe(200);
    expect(cur.body.card).toMatchObject({ slug, isPublic: true });
    expect(cur.body.card.url).toMatch(new RegExp(`/c/${slug}$`));
    expect(cur.body.stats).toBeTruthy();
    const data = { ...cur.body.card.data, description: 'תיאור מעודכן לבדיקה', website: 'https://example.com', phone: '+972500009999' };
    const put = await agent.put('/api/me/card').set('x-csrf-token', csrf).send({ data, template: 'BOLD' });
    expect(put.status).toBe(200);
    expect(put.body.url).toMatch(new RegExp(`/c/${slug}$`));
    const pub = await request(app()).get(`/c/${slug}`);
    expect(pub.text).toContain('תיאור מעודכן לבדיקה');
    expect(pub.text).toContain('data-ch="WEBSITE"');
    expect(pub.text).not.toContain('500009999'); // phone changes only through the verified phone flow
    const after = await prisma.digitalCard.findUniqueOrThrow({ where: { advertiserId: advId } });
    expect(after.slug).toBe(slug);
    expect(await prisma.digitalCard.count({ where: { advertiserId: advId } })).toBe(1);
  });

  it('a card survives logout and a new login', async () => {
    const first = await advertiserAgent(advId);
    await first.agent.post('/api/auth/logout').set('x-csrf-token', first.csrf);
    const again = await advertiserAgent(advId);
    const r = await again.agent.get('/api/me/card');
    expect(r.body.card.slug).toBe(slug);
    expect(r.body.card.data.description).toBe('תיאור מעודכן לבדיקה');
  });
});

describe('permissions and inactive subscriptions', () => {
  it('a BASIC advertiser cannot edit a card, and an advertiser can only ever reach their own card', async () => {
    const a = await A();
    const t = await registerAdvertiser({ joinCode, category: 'אינסטלציה', plan: 'BASIC', fullName: 'בעל מקצוע בסיס', businessName: 'בסיס', phone: '0500000852' });
    await hostResponds(t, 'APPROVE');
    await payJoinFee(t);
    const basic = await prisma.advertiser.findUniqueOrThrow({ where: { phone: '+972500000852' } });
    await installForAdvertiser(basic.id, a.installer, a.admin);
    const { agent, csrf } = await advertiserAgent(basic.id);
    const r = await agent.put('/api/me/card').set('x-csrf-token', csrf).send({ data: { fullName: 'פריצה', phone: '0500000000' } });
    expect(r.status).toBe(403);
    const mine = await agent.get('/api/me/card');
    expect(mine.body.card).toBeNull();
    expect((await agent.get('/api/admin/cards')).status).toBe(403);
    const other = await prisma.digitalCard.findUniqueOrThrow({ where: { advertiserId: advId } });
    expect(other.data).toMatchObject({ description: 'תיאור מעודכן לבדיקה' });
  });

  it('staff can create a card for a PLUS advertiser once (repeated clicks do not duplicate)', async () => {
    const plus = await prisma.plan.findUniqueOrThrow({ where: { code: 'PLUS' } });
    const basic = await prisma.advertiser.findUniqueOrThrow({ where: { phone: '+972500000852' } });
    const sub = await prisma.subscription.findFirstOrThrow({ where: { advertiserId: basic.id } });
    const { agent, csrf } = await staffAgent('admin');
    expect((await agent.post(`/api/admin/advertisers/${basic.id}/card`).set('x-csrf-token', csrf)).status).toBe(400); // BASIC has no card
    await prisma.subscription.update({ where: { id: sub.id }, data: { planId: plus.id } });
    const [r1, r2] = await Promise.all([
      agent.post(`/api/admin/advertisers/${basic.id}/card`).set('x-csrf-token', csrf),
      agent.post(`/api/admin/advertisers/${basic.id}/card`).set('x-csrf-token', csrf),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r1.body.id).toBe(r2.body.id);
    expect(await prisma.digitalCard.count({ where: { advertiserId: basic.id } })).toBe(1);
    expect((await request(app()).get(`/c/${r1.body.slug}`)).status).toBe(200); // active subscription → published at once
  });

  it('operations staff can view cards but not change them; admins can take a card down and back up', async () => {
    const card = await prisma.digitalCard.findUniqueOrThrow({ where: { advertiserId: advId } });
    const ops = await staffAgent('ops');
    expect((await ops.agent.get('/api/admin/cards')).status).toBe(200);
    expect((await ops.agent.post(`/api/admin/cards/${card.id}/status`).set('x-csrf-token', ops.csrf).send({ status: 'INACTIVE', reason: 'בדיקה' })).status).toBe(403);
    expect((await ops.agent.put(`/api/admin/cards/${card.id}`).set('x-csrf-token', ops.csrf).send({ data: card.data })).status).toBe(403);

    const adm = await staffAgent('admin');
    const off = await adm.agent.post(`/api/admin/cards/${card.id}/status`).set('x-csrf-token', adm.csrf).send({ status: 'INACTIVE', reason: 'תוכן לבדיקה' });
    expect(off.status).toBe(200);
    expect(off.body.isPublic).toBe(false);
    const hidden = await request(app()).get(`/c/${slug}`);
    expect(hidden.text).not.toContain('כרטיס ושות׳');
    const on = await adm.agent.post(`/api/admin/cards/${card.id}/status`).set('x-csrf-token', adm.csrf).send({ status: 'ACTIVE', reason: 'אושר' });
    expect(on.body.isPublic).toBe(true);
    expect((await request(app()).get(`/c/${slug}`)).text).toContain('כרטיס ושות׳');
    const log = await prisma.auditLog.count({ where: { entityId: card.id, action: 'card.status' } });
    expect(log).toBeGreaterThanOrEqual(2);
  });

  it('a past-due card follows the same debt policy as its QR code (open decision #9); a cancelled one is hidden', async () => {
    const sub = await prisma.subscription.findFirstOrThrow({ where: { advertiserId: advId } });
    const dunningOff = { maxAttempts: 3, retryAfterDays: [3, 7, 14], disableRouteOnDebt: false, autoDisableAfterMax: false, decided: false };
    const neutral = { FROZEN: 'NEUTRAL', CANCELLED: 'NEUTRAL', PAST_DUE: 'NEUTRAL', PENDING: 'NEUTRAL' };
    await prisma.subscription.update({ where: { id: sub.id }, data: { status: 'PAST_DUE' } });
    // default: debt → neutral page, exactly like the QR code
    expect((await request(app()).get(`/c/${slug}`)).text).not.toContain('כרטיס ושות׳');
    // company decides debt keeps destinations working → the card is reachable
    await setSetting('routing.inactiveBehavior', { ...neutral, PAST_DUE: 'ACTIVE_DESTINATION' });
    expect((await request(app()).get(`/c/${slug}`)).text).toContain('כרטיס ושות׳');
    // …unless the dunning policy disables destinations on debt
    await setSetting('billing.dunning', { ...dunningOff, disableRouteOnDebt: true });
    expect((await request(app()).get(`/c/${slug}`)).text).not.toContain('כרטיס ושות׳');
    await setSetting('billing.dunning', dunningOff);
    await setSetting('routing.inactiveBehavior', neutral);
    await prisma.subscription.update({ where: { id: sub.id }, data: { status: 'ACTIVE' } });

    const a = await A();
    await cancelSubscription(sub.id, a.admin, 'בדיקה');
    const r = await request(app()).get(`/c/${slug}`);
    expect(r.status).toBe(200);
    expect(r.text).not.toContain('כרטיס ושות׳');
    expect((await prisma.digitalCard.findUniqueOrThrow({ where: { advertiserId: advId } })).status).toBe('INACTIVE');
    expect(await prisma.digitalCard.count({ where: { advertiserId: advId } })).toBe(1); // nothing deleted
  });
});
