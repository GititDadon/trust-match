// Gaps found in the requirement-by-requirement review against the 90-page spec (finding 10):
// slide 78 – production delay reaches the waiting advertisers; expiring payment method gets a reminder;
// slide 82 – privacy requests: access export (own data only, no payment tokens) and approved erasure.
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/db.js';
import { resetDb, stock, actors, activeHost, app, staffAgent } from './helpers.js';
import { registerAdvertiser, hostResponds, payJoinFee } from '../src/dev/scenario.js';
import { markProductionDelayed } from '../src/domain/plaques.js';
import { handlePaymentWebhook } from '../src/domain/billing.js';
import { payments } from '../src/providers/payments.js';
import { decideApproval } from '../src/domain/approvals.js';
import { cancelSubscription } from '../src/domain/subscriptions.js';
import { magicLinkFor } from '../src/auth/magic.js';

let advId: string;
let otherId: string;

beforeAll(async () => {
  await resetDb();
  await stock('חשמל', 2);
  const h = await activeHost();
  // no stock for אינסטלציה → the advertiser waits for production
  const t = await registerAdvertiser({ joinCode: h.joinCode, category: 'אינסטלציה', plan: 'BASIC', fullName: 'מחכה לייצור', businessName: 'אינסטלציה בהמתנה', phone: '0500000791' });
  await hostResponds(t, 'APPROVE');
  await payJoinFee(t);
  advId = (await prisma.advertiser.findUniqueOrThrow({ where: { phone: '+972500000791' } })).id;
  const t2 = await registerAdvertiser({ joinCode: h.joinCode, category: 'חשמל', plan: 'BASIC', fullName: 'אחר', businessName: 'חשמל אחר', phone: '0500000792' });
  otherId = (await prisma.advertiser.findUniqueOrThrow({ where: { phone: '+972500000792' } })).id;
  void t2;
}, 60_000);

describe('slide 78 – edge cases that must reach the advertiser', () => {
  it('a production delay updates the expected installation date and messages each waiting advertiser', async () => {
    const a = await actors();
    const sub = await prisma.subscription.findFirstOrThrow({ where: { advertiserId: advId } });
    expect(sub.status).toBe('PENDING_INSTALLATION');
    const cat = await prisma.category.findFirstOrThrow({ where: { name: 'אינסטלציה' } });
    const po = await prisma.productionOrder.create({ data: { number: 'PO-REVIEW-1', supplier: 'ספק', status: 'SENT', notes: JSON.stringify({ [cat.id]: 1 }) } });
    const newDate = new Date(Date.now() + 20 * 86400_000);
    await markProductionDelayed(po.id, newDate, a.ops);
    const after = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    expect(after.expectedInstallDate!.getTime()).toBeGreaterThan(newDate.getTime() - 86400_000);
    const msg = await prisma.notification.findFirst({ where: { recipientId: advId, templateKey: 'production_delayed' } });
    expect(msg?.body).toContain('מתעכב');
    expect(await prisma.notification.count({ where: { recipientId: otherId, templateKey: 'production_delayed' } })).toBe(0); // other category untouched
  });
  it('a provider report of an expiring payment method sends a secure update link', async () => {
    const sub = await prisma.subscription.findFirstOrThrow({ where: { advertiserId: advId } });
    const body = JSON.stringify({ id: 'evt_pm_expiring_1', type: 'payment_method.expiring', data: { key: sub.paymentToken } });
    expect(await handlePaymentWebhook(body, payments().signWebhook(body))).toEqual({ processed: true });
    const msg = await prisma.notification.findFirstOrThrow({ where: { recipientId: advId, templateKey: 'card_expiring' } });
    expect(msg.body).toMatch(/\/pay\/update\//);
  });
});

describe('slide 82 – privacy requests', () => {
  it('an advertiser downloads their own data – without payment tokens – and cannot fetch anyone else\'s', async () => {
    const agent = request.agent(app());
    await agent.get(new URL(await magicLinkFor({ advertiserId: advId })).pathname);
    const r = await agent.get('/api/me/privacy-export');
    expect(r.status).toBe(200);
    expect(r.body.person.phone).toBe('+972500000791');
    expect(JSON.stringify(r.body)).not.toContain('paymentToken');
    expect((await agent.get(`/api/admin/advertisers/${otherId}/privacy-export`)).status).toBe(403);
  });
  it('erasure is refused while the subscription is live, and needs a second person to approve', async () => {
    const a = await actors();
    const { agent, csrf } = await staffAgent('admin');
    const live = await agent.post(`/api/admin/advertisers/${advId}/privacy-erase`).set('x-csrf-token', csrf).send({ reason: 'בקשת הלקוח בכתב' });
    expect(live.status).toBe(400);
    const sub = await prisma.subscription.findFirstOrThrow({ where: { advertiserId: advId } });
    await cancelSubscription(sub.id, a.admin, 'סיום לפני מחיקה');
    const ok = await agent.post(`/api/admin/advertisers/${advId}/privacy-erase`).set('x-csrf-token', csrf).send({ reason: 'בקשת הלקוח בכתב' });
    expect(ok.status).toBe(200);
    const ap = await prisma.approvalRequest.findFirstOrThrow({ where: { type: 'PRIVACY_ERASE', entityId: advId } });
    await expect(decideApproval(ap.id, a.admin, a.admin.perms, 'APPROVE')).rejects.toThrow(); // the requester cannot approve
    await decideApproval(ap.id, a.admin2, a.admin2.perms, 'APPROVE');
    const adv = await prisma.advertiser.findUniqueOrThrow({ where: { id: advId } });
    expect(adv.anonymizedAt).toBeTruthy();
    expect(adv.fullName).toBe('פרטים הוסרו');
    expect(adv.phone).not.toContain('500000791');
    expect(await prisma.payment.count({ where: { advertiserId: advId } })).toBeGreaterThan(0); // financial records kept
    const notes = await prisma.notification.findMany({ where: { recipientId: advId } });
    expect(notes.every((n) => !n.body.includes('מחכה לייצור'))).toBe(true);
  });
});
