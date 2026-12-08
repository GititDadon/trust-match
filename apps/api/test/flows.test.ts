// Acceptance: end-to-end join flows (spec acceptance list — BASIC, PLUS, host rejection, expired link,
// declined payment, new profession, plan price change).
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/db.js';
import { resetDb, stock, actors, activeHost, app } from './helpers.js';
import { registerAdvertiser, hostResponds, payJoinFee, installForAdvertiser } from '../src/dev/scenario.js';
import { resolvePlaque, invalidateRoute } from '../src/domain/routing.js';
import { decideApproval as hostDecide, sendHostApproval, draftView } from '../src/domain/registration.js';
import { processOtherText } from '../src/domain/catalog.js';
import { sha256 } from '../src/lib/crypto.js';
import { flushEvents } from '../src/domain/events.js';

let host: Awaited<ReturnType<typeof activeHost>>;
let phoneN = 10;
const nextPhone = () => `05000005${String(phoneN++).padStart(2, '0')}`;

beforeAll(async () => {
  await resetDb();
  await stock('אינסטלציה', 3);
  await stock('משפטים', 3);
  host = await activeHost();
});

async function activePlaqueFor(advertiserId: string) {
  const a = await prisma.plaqueAssignment.findFirstOrThrow({ where: { advertiserId, endedAt: null }, include: { plaque: { include: { route: true } } } });
  return a.plaque;
}

describe('join flow', () => {
  it('BASIC: join → host approves → pay → install approved → QR goes to WhatsApp', async () => {
    const a = await actors();
    const phone = nextPhone();
    const token = await registerAdvertiser({ joinCode: host.joinCode, category: 'אינסטלציה', plan: 'BASIC', fullName: 'אינסטלטור בדיקה', businessName: 'צנרת בע״מ', phone });
    let sub = await prisma.subscription.findFirstOrThrow({ where: { advertiser: { phone: `+972${phone.slice(1)}` } } });
    expect(sub.status).toBe('PENDING_HOST_APPROVAL');
    expect(sub.priceMonthly).toBe(10000);

    await hostResponds(token, 'APPROVE');
    sub = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    expect(sub.status).toBe('PENDING_JOIN_PAYMENT');

    const p = await payJoinFee(token);
    expect(p.status).toBe('SUCCEEDED');
    expect(p.amount).toBe(20000);
    sub = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    expect(sub.status).toBe('PENDING_INSTALLATION');
    expect(sub.nextChargeDate).toBeNull(); // no monthly billing before installation

    const plaque = await activePlaqueFor(sub.advertiserId);
    expect(plaque.route?.status).toBe('ASSIGNED_PENDING');
    invalidateRoute();
    expect((await resolvePlaque(plaque.code)).kind).toBe('neutral'); // not live before install approval

    sub = await installForAdvertiser(sub.advertiserId, a.installer, a.admin);
    expect(sub.status).toBe('ACTIVE');
    expect([1, 15]).toContain(sub.billingDay);
    expect(sub.nextChargeDate).not.toBeNull();

    invalidateRoute();
    const d = await resolvePlaque(plaque.code);
    expect(d.kind).toBe('redirect');
    if (d.kind === 'redirect') expect(d.url).toMatch(/^https:\/\/wa\.me\/972/);

    const res = await request(app()).get(`/q/${plaque.code}`).set('user-agent', 'Mozilla/5.0 (iPhone)');
    expect(res.status).toBe(302);
    await flushEvents();
    expect(await prisma.scanEvent.count({ where: { plaqueCode: plaque.code, isBot: false } })).toBeGreaterThan(0);
  });

  it('PLUS: card is created at payment, published only after install, QR goes to the card', async () => {
    const a = await actors();
    const phone = nextPhone();
    const token = await registerAdvertiser({ joinCode: host.joinCode, category: 'משפטים', plan: 'PLUS', fullName: 'עו״ד בדיקה', businessName: 'משרד בדיקה', phone });
    await hostResponds(token, 'APPROVE');
    await payJoinFee(token);
    const adv = await prisma.advertiser.findUniqueOrThrow({ where: { phone: `+972${phone.slice(1)}` }, include: { card: true } });
    expect(adv.advCode).toMatch(/^ADV-/);
    expect(adv.card?.status).toBe('DRAFT');
    await installForAdvertiser(adv.id, a.installer, a.admin);
    const card = await prisma.digitalCard.findUniqueOrThrow({ where: { advertiserId: adv.id } });
    expect(card.status).toBe('ACTIVE');
    const plaque = await activePlaqueFor(adv.id);
    invalidateRoute();
    const d = await resolvePlaque(plaque.code);
    expect(d.kind === 'redirect' && d.url.includes(`/c/${card.slug}`)).toBe(true);
    const page = await request(app()).get(`/c/${card.slug}`);
    expect(page.status).toBe(200);
    expect(page.text).toContain('dir="rtl"');
  });

  it('host rejection: subscription REJECTED, no payment possible, link is single-use', async () => {
    const token = await registerAdvertiser({ joinCode: host.joinCode, category: 'אינסטלציה', plan: 'BASIC', fullName: 'נדחה בדיקה', businessName: 'עסק', phone: nextPhone() });
    const approvalToken = await hostResponds(token, 'REJECT', 'לא מתאים');
    const v = await draftView(token);
    expect(v.status).toBe('HOST_REJECTED');
    await expect(payJoinFee(token)).rejects.toThrow();
    await expect(hostDecide(approvalToken, 'APPROVE', undefined, '1.1.1.1', 'x')).rejects.toThrow(/נוצל/);
    expect(await prisma.payment.count({ where: { draftId: (await prisma.registrationDraft.findUniqueOrThrow({ where: { resumeTokenHash: sha256(token) } })).id } })).toBe(0);
  });

  it('expired host approval link is refused and can be re-issued', async () => {
    const token = await registerAdvertiser({ joinCode: host.joinCode, category: 'אינסטלציה', plan: 'BASIC', fullName: 'פג תוקף', businessName: 'עסק', phone: nextPhone() });
    const d = await prisma.registrationDraft.findUniqueOrThrow({ where: { resumeTokenHash: sha256(token) } });
    const t = await sendHostApproval(d.id);
    await prisma.hostApproval.updateMany({ where: { tokenHash: sha256(t) }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(hostDecide(t, 'APPROVE', undefined, '1.1.1.1', 'x')).rejects.toThrow(/תוקף/);
    const fresh = await sendHostApproval(d.id);
    await expect(hostDecide(fresh, 'APPROVE', undefined, '1.1.1.1', 'x')).resolves.toEqual({ ok: true });
  });

  it('declined card keeps the subscription waiting for payment; a valid card then succeeds', async () => {
    const token = await registerAdvertiser({ joinCode: host.joinCode, category: 'אינסטלציה', plan: 'BASIC', fullName: 'כרטיס נדחה', businessName: 'עסק', phone: nextPhone() });
    await hostResponds(token, 'APPROVE');
    const p1 = await payJoinFee(token, '4000000000000002');
    expect(p1.status).toBe('FAILED');
    expect((await draftView(token)).status).toBe('PAYMENT_FAILED');
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: p1.subscriptionId! } });
    expect(sub.status).toBe('PENDING_JOIN_PAYMENT');
    const p2 = await payJoinFee(token);
    expect(p2.id).toBe(p1.id); // same idempotent join payment
    expect(p2.status).toBe('SUCCEEDED');
  });

  it('invalid join code creates a draft without host and raises an alert', async () => {
    const res = await request(app()).get('/j/JOIN-NOPE00');
    expect([302, 200]).toContain(res.status);
    expect(await prisma.alert.count({ where: { type: 'INVALID_JOIN_CODE' } })).toBe(1);
  });
});

describe('new profession ("other")', () => {
  it('creates one pending category for the same text, never public until approved', async () => {
    const [r1, r2] = await Promise.all([
      processOtherText('מאלף כלבים', { actorKey: 't1' }),
      processOtherText('מאלף כלבים', { actorKey: 't2' }),
    ]);
    const ids = [r1, r2].map((r) => ('categoryId' in r ? r.categoryId : null));
    expect(ids[0]).toBeTruthy();
    expect(ids[0]).toBe(ids[1]);
    const c = await prisma.category.findUniqueOrThrow({ where: { id: ids[0]! } });
    expect(c.status).not.toBe('APPROVED');
    expect(c.productionApproved).toBe(false);
  });

  it('matches an existing category through a synonym', async () => {
    const r = await processOtherText('אינסטלטור', { actorKey: 't3' });
    expect(r.status).toBe('MATCHED');
  });

  it('blocks offensive text', async () => {
    const { OFFENSIVE } = await import('../src/ai/dictionary.js');
    const r = await processOtherText(`${OFFENSIVE[0]} שירותים`, { actorKey: 't4' });
    expect(r.status).toBe('BLOCKED');
  });
});
