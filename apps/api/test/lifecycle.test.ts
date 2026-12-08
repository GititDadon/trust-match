// Acceptance (spec §14): phone change, plan change, cancellation, reassignment and override behave as specified at the QR level.
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/db.js';
import { resetDb, stock, actors, activeHost, app } from './helpers.js';
import { registerAdvertiser, hostResponds, payJoinFee, installForAdvertiser } from '../src/dev/scenario.js';
import { cancelSubscription, changePhone, changePlan } from '../src/domain/subscriptions.js';
import { reassignPlaque, setOverride } from '../src/domain/plaques.js';
import { invalidateRoute } from '../src/domain/routing.js';
import { flushEvents } from '../src/domain/events.js';

async function activeAdvertiser(phone: string, plan: 'BASIC' | 'PLUS', category = 'חשמל') {
  const a = await actors();
  const h = await activeHost();
  const token = await registerAdvertiser({ joinCode: h.joinCode, category, plan, fullName: `מפרסם ${phone}`, businessName: `עסק ${phone}`, phone });
  await hostResponds(token, 'APPROVE');
  await payJoinFee(token);
  const adv = await prisma.advertiser.findUniqueOrThrow({ where: { phone: `+972${phone.slice(1)}` } });
  const sub = await installForAdvertiser(adv.id, a.installer, a.admin);
  const asg = await prisma.plaqueAssignment.findFirstOrThrow({ where: { subscriptionId: sub.id, endedAt: null }, include: { plaque: { include: { route: true } } } });
  return { adv, sub, host: h, plaque: asg.plaque, code: asg.plaque.route!.code };
}
const scan = async (code: string) => { invalidateRoute(); return request(app()).get(`/q/${code}`).set('user-agent', 'Mozilla/5.0 (iPhone) test'); };

beforeAll(async () => {
  await resetDb();
  await stock('חשמל', 6);
});

describe('advertiser changes', () => {
  it('a verified phone change moves the WhatsApp destination immediately', async () => {
    const { adv, code } = await activeAdvertiser('0500000801', 'BASIC');
    expect((await scan(code)).headers.location).toContain('wa.me/972500000801');
    const a = await actors();
    await changePhone(adv.id, '0500000899', a.admin, { whatsappToo: true });
    const r = await scan(code);
    expect(r.status).toBe(302);
    expect(r.headers.location).toContain('wa.me/972500000899');
  });

  it('a plan change updates capabilities: PLUS → BASIC moves the QR from the card to WhatsApp and unpublishes the card', async () => {
    const { adv, sub, code } = await activeAdvertiser('0500000802', 'PLUS');
    expect((await scan(code)).headers.location).toMatch(/\/c\/[^?]+\?src=plaque$/);
    const a = await actors();
    const basic = await prisma.plan.findUniqueOrThrow({ where: { code: 'BASIC' } });
    await changePlan(sub.id, basic.id, a.admin);
    expect((await scan(code)).headers.location).toContain('wa.me/');
    expect((await prisma.digitalCard.findUniqueOrThrow({ where: { advertiserId: adv.id } })).status).toBe('INACTIVE');
    const s = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    expect(s.priceMonthly).toBe(basic.monthlyPrice);
  });
});

describe('cancellation', () => {
  it('disables the QR (neutral page), ends the assignment and opens a collection task', async () => {
    const { sub, plaque, code } = await activeAdvertiser('0500000803', 'BASIC');
    const a = await actors();
    await cancelSubscription(sub.id, a.admin, 'בקשת לקוח');
    const r = await scan(code);
    expect(r.status).toBe(200); // neutral page, no redirect
    expect(r.headers.location).toBeUndefined();
    const p = await prisma.plaque.findUniqueOrThrow({ where: { id: plaque.id }, include: { assignments: true } });
    expect(p.physicalStatus).toBe('PENDING_COLLECTION');
    expect(p.assignments.every((x) => x.endedAt)).toBe(true);
    expect(await prisma.installationTask.count({ where: { plaqueId: plaque.id, kind: 'COLLECT' } })).toBe(1);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).nextChargeDate).toBeNull();
  });
});

describe('reassignment', () => {
  it('keeps the printed QR code, routes to the new advertiser only and isolates scan history', async () => {
    const first = await activeAdvertiser('0500000804', 'BASIC');
    await scan(first.code);
    await flushEvents();
    const before = await prisma.scanEvent.count({ where: { plaqueCode: first.code, advertiserId: first.adv.id } });
    expect(before).toBeGreaterThan(0);

    const second = await activeAdvertiser('0500000805', 'BASIC');
    const a = await actors();
    await reassignPlaque(first.plaque.id, second.adv.id, second.host.id, second.sub.id, a.admin);
    const route = await prisma.qrRoute.findUniqueOrThrow({ where: { plaqueId: first.plaque.id } });
    expect(route.code).toBe(first.code); // same printed QR
    expect((await scan(first.code)).headers.location).toContain('wa.me/972500000805');
    await flushEvents();
    // new scans belong to the new advertiser; the old advertiser's history is untouched
    expect(await prisma.scanEvent.count({ where: { plaqueCode: first.code, advertiserId: first.adv.id } })).toBe(before);
    expect(await prisma.scanEvent.count({ where: { plaqueCode: first.code, advertiserId: second.adv.id } })).toBeGreaterThan(0);
  });
});

describe('manual override', () => {
  it('requires https, applies only while the subscription is active, and never bypasses an inactive status', async () => {
    const { sub, plaque, code } = await activeAdvertiser('0500000806', 'BASIC');
    const a = await actors();
    await expect(setOverride(plaque.id, 'http://insecure.example', a.admin)).rejects.toThrow();
    await setOverride(plaque.id, 'https://example.com/landing', a.admin);
    expect((await scan(code)).headers.location).toBe('https://example.com/landing');
    await prisma.subscription.update({ where: { id: sub.id }, data: { status: 'FROZEN' } });
    const r = await scan(code);
    expect(r.headers.location).toBeUndefined();
  });
});
