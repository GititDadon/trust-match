// Privacy requests (spec slide 82: "בקשות פרטיות ומחיקה – תהליך עיון, תיקון ומחיקה בהתאם לדין; ארכוב ואנונימיזציה").
// • Access: a full export of what the system holds about an advertiser (the advertiser can download their own; staff
//   can prepare it). Payment tokens, password hashes and internal notes of other people are never included.
// • Correction: through the existing edit screens (details, card, verified phone change) – all audited.
// • Erasure: never automatic and never a hard delete. It is a request that needs a second person's approval
//   (PRIVACY_ERASE). On approval, identifying details are replaced, the card is taken down and its contents cleared,
//   uploaded images are detached, and analytics keep only anonymous counts. Financial and tax records (payments,
//   accounting documents) are kept as the law requires. How long records are retained is open decision #22.
import { prisma } from '../db.js';
import { audit, type Actor } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { requestApproval, registerApprovalExecutor } from './approvals.js';
import { transitionCard } from './state.js';
import { notifyRouteChange } from './routing.js';

export async function exportAdvertiserData(advertiserId: string, actor: Actor) {
  const a = await prisma.advertiser.findUnique({
    where: { id: advertiserId },
    include: {
      category: { select: { name: true } },
      subscriptions: { include: { plan: { select: { name: true, code: true } }, events: { select: { fromStatus: true, toStatus: true, reason: true, at: true } } } },
      card: { include: { versions: { select: { version: true, data: true, createdAt: true, source: true } } } },
      payments: { select: { kind: true, amount: true, status: true, periodKey: true, createdAt: true, settledAt: true, refundedAmount: true, description: true } },
      agreementAcceptances: { select: { acceptedAt: true, ip: true, hash: true, agreement: { select: { title: true, version: true } } } },
      assignments: { select: { startedAt: true, endedAt: true, host: { select: { businessName: true } }, plaque: { select: { code: true } } } },
    },
  });
  if (!a) throw notFound();
  const notifications = await prisma.notification.findMany({ where: { recipientType: 'ADVERTISER', recipientId: advertiserId }, select: { channel: true, templateKey: true, body: true, status: true, createdAt: true } });
  const activity = await prisma.activityDaily.findMany({ where: { advertiserId }, select: { date: true, scans: true, visitsPlaque: true, visitsShare: true, visitsDirect: true, clicks: true } });
  const subs = a.subscriptions.map(({ paymentToken: _t, ...s }: { paymentToken: string | null } & Record<string, unknown>) => s); // never export payment tokens
  await audit(prisma, actor, 'Advertiser', advertiserId, 'privacy.export');
  return {
    exportedAt: new Date().toISOString(),
    person: { fullName: a.fullName, businessName: a.businessName, phone: a.phone, whatsapp: a.whatsapp, email: a.email, address: a.address, serviceAreas: a.serviceAreas, contactConsent: a.contactConsent, category: a.category.name, advCode: a.advCode, createdAt: a.createdAt, anonymizedAt: a.anonymizedAt },
    subscriptions: subs, card: a.card, payments: a.payments, agreements: a.agreementAcceptances, placements: a.assignments, notifications, activity,
  };
}

/** Opens an erasure request; it runs only after a different authorised person approves it. */
export async function requestErasure(advertiserId: string, reason: string, actor: Actor) {
  const a = await prisma.advertiser.findUnique({ where: { id: advertiserId }, include: { subscriptions: true } });
  if (!a) throw notFound();
  if (a.anonymizedAt) throw conflict('פרטי המפרסם כבר הוסרו');
  const live = a.subscriptions.filter((s) => !['CANCELLED', 'REJECTED'].includes(s.status));
  if (live.length) throw badRequest('יש לסיים את המנוי לפני מחיקת פרטים אישיים');
  const debt = await prisma.payment.count({ where: { advertiserId, status: { in: ['FAILED', 'UNKNOWN', 'PENDING', 'PROCESSING'] } } });
  if (debt) throw badRequest('קיימים תשלומים פתוחים; יש להסדיר אותם לפני המחיקה');
  return requestApproval(prisma, { type: 'PRIVACY_ERASE', title: `מחיקת פרטים אישיים – ${a.fullName}`, entityType: 'Advertiser', entityId: advertiserId, payload: { advertiserId, reason }, requestedById: actor.id, note: reason });
}

registerApprovalExecutor('PRIVACY_ERASE', async (tx, p: { advertiserId: string; reason: string }, actor) => {
  const a = await tx.advertiser.findUniqueOrThrow({ where: { id: p.advertiserId }, include: { card: true, subscriptions: true } });
  if (a.anonymizedAt) return;
  if (a.subscriptions.some((s) => !['CANCELLED', 'REJECTED'].includes(s.status))) throw conflict('למפרסם יש מנוי פעיל');
  const tag = a.id.slice(-8);
  await tx.advertiser.update({
    where: { id: a.id },
    data: { fullName: 'פרטים הוסרו', businessName: `עסק ${tag}`, phone: `+000${tag}`, whatsapp: `+000${tag}`, email: null, address: null, serviceAreas: undefined, notes: null, imageKind: 'ICON', imageFileId: null, contactConsent: false, anonymizedAt: new Date() },
  });
  if (a.card) {
    if (a.card.status !== 'INACTIVE') await transitionCard(tx, a.card.id, 'INACTIVE', actor, 'מחיקת פרטים אישיים');
    const blank = { fullName: 'פרטים הוסרו', businessName: `עסק ${tag}`, services: [], phone: `+000${tag}`, whatsapp: `+000${tag}`, imageKind: 'ICON', aiSuggested: [] };
    await tx.digitalCard.update({ where: { id: a.card.id }, data: { data: blank as never } });
    await tx.cardVersion.updateMany({ where: { cardId: a.card.id }, data: { data: blank as never } });
  }
  await tx.storedFile.updateMany({ where: { ownerType: 'ADVERTISER', ownerId: a.id }, data: { isPublic: false } });
  await tx.registrationDraft.updateMany({ where: { advertiserId: a.id }, data: { fullName: 'פרטים הוסרו', businessName: null, phone: null, whatsapp: null, email: null, cardDraft: undefined } });
  await tx.cardVisit.updateMany({ where: { advertiserId: a.id }, data: { ipHash: null, userAgent: '', referrer: null } });
  await tx.scanEvent.updateMany({ where: { advertiserId: a.id }, data: { ipHash: null, userAgent: '' } });
  await tx.notification.updateMany({ where: { recipientType: 'ADVERTISER', recipientId: a.id }, data: { toAddress: '—', body: '(הוסר)' } });
  await tx.user.updateMany({ where: { advertiserId: a.id }, data: { status: 'BLOCKED' } });
  await audit(tx, actor, 'Advertiser', a.id, 'privacy.erased', { reason: p.reason });
  await notifyRouteChange(tx);
});
