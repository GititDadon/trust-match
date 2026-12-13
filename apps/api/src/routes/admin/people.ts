// Admin: hosts (spec p.24-30, p.69-71) and advertisers / pending requests (p.31-36, p.72-74).
import { Router } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { prisma } from '../../db.js';
import { ah, page, parse } from '../../lib/http.js';
import { requirePerm, can } from '../../auth/session.js';
import { actorFromReq, audit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { sendCsv } from '../../lib/csv.js';
import { normalizePhone } from '../../lib/phone.js';
import {
  activateHost, activationChecklist, createHost, createJoinPlaque, freezeHost, regenerateJoinCode,
  requestCommissionChange, revealBank, setBank, terminateHost, updateHost,
} from '../../domain/hosts.js';
import { joinUrl, qrSvg } from '../../domain/plaques.js';
import { magicLinkFor } from '../../auth/magic.js';
import { notify, recipientForAdvertiser, recipientForHost } from '../../domain/notifications.js';
import { hostPortal, advertiserHome, advertiserStats, plaqueTracking } from '../../domain/portal.js';
import { adminApproveWithoutHost, sendHostApproval, resumeUrl } from '../../domain/registration.js';
import {
  addHost, cancelSubscription, changeBillingDay, changePhone, changePlan, freezeSubscription,
  reactivateSubscription, setBenefit, transferHost,
} from '../../domain/subscriptions.js';
import { updateCard, cardDataSchema, cardUrl, cardVisibility, createCardForAdvertiser, listCards, setCardStatus, CARD_SORTS } from '../../domain/cards.js';
import multer from 'multer';
import { processImage, parseCrop } from '../registration.js';
import { saveFile, signedFileUrl } from '../../providers/storage.js';
import { getSetting } from '../../lib/settings.js';
import { decryptField } from '../../lib/crypto.js';
import { SUBSCRIPTION_LABELS } from '../../domain/state.js';

export const adminPeople = Router();

const hostInput = z.object({
  businessName: z.string().min(2).max(120), businessType: z.string().min(2).max(80), ownerName: z.string().min(2).max(80),
  phone: z.string().min(9).max(20), email: z.string().email().max(120).nullable().optional(), address: z.string().min(2).max(200),
  city: z.string().min(2).max(60), hours: z.string().max(200).nullable().optional(), taxId: z.string().min(8).max(12), notes: z.string().max(2000).nullable().optional(),
});

// ───────────── Hosts ─────────────
async function hostRows(where: Record<string, unknown>, take?: number, skip?: number) {
  const hosts = await prisma.host.findMany({ where, orderBy: { createdAt: 'desc' }, take, skip });
  const ids = hosts.map((h) => h.id);
  const [subs, comm, terms] = await Promise.all([
    prisma.subscription.groupBy({ by: ['hostId', 'status'], where: { hostId: { in: ids } }, _count: true, _sum: { priceMonthly: true } }),
    prisma.hostCommission.groupBy({ by: ['hostId'], where: { hostId: { in: ids }, status: { in: ['ACCRUED', 'LOCKED'] } }, _sum: { amount: true } }),
    prisma.hostCommissionTerm.findMany({ where: { hostId: { in: ids }, effectiveFrom: { lte: new Date() } }, orderBy: { effectiveFrom: 'desc' } }),
  ]);
  return hosts.map((h) => {
    const s = subs.filter((x) => x.hostId === h.id);
    const active = s.filter((x) => x.status === 'ACTIVE');
    return {
      id: h.id, code: h.code, businessName: h.businessName, businessType: h.businessType, ownerName: h.ownerName, phone: h.phone, city: h.city,
      status: h.status, joinedAt: h.joinedAt, activeAdvertisers: active.reduce((a, x) => a + x._count, 0),
      pending: s.filter((x) => ['PENDING_HOST_APPROVAL', 'PENDING_JOIN_PAYMENT', 'PENDING_INSTALLATION'].includes(x.status)).reduce((a, x) => a + x._count, 0),
      monthlyRevenue: active.reduce((a, x) => a + (x._sum.priceMonthly ?? 0), 0),
      balance: comm.find((c) => c.hostId === h.id)?._sum.amount ?? 0,
      rate: terms.find((t) => t.hostId === h.id)?.rate ?? null, hasBank: !!h.bankLast4,
    };
  });
}

adminPeople.get('/hosts', requirePerm('hosts.read'), ah(async (req, res) => {
  const q = parse(z.object({ q: z.string().optional(), status: z.string().optional(), city: z.string().optional(), export: z.string().optional() }), req.query);
  const where: Record<string, unknown> = {};
  if (q.status) where.status = q.status;
  if (q.city) where.city = q.city;
  if (q.q) where.OR = [{ businessName: { contains: q.q, mode: 'insensitive' } }, { ownerName: { contains: q.q, mode: 'insensitive' } }, { code: { contains: q.q.toUpperCase() } }];
  if (q.export) {
    if (!can(req, 'data.export')) throw badRequest('אין הרשאת ייצוא');
    const rows = await hostRows(where);
    await audit(prisma, actorFromReq(req), 'Host', '*', 'export', { after: { count: rows.length } });
    return sendCsv(res, 'hosts.csv', rows.map((r) => ({ ...r, rate: r.rate?.toString() ?? '', monthlyRevenue: r.monthlyRevenue / 100, balance: can(req, 'hosts.finance') ? r.balance / 100 : '' })));
  }
  const p = page(req.query);
  const [rows, total, cities] = await Promise.all([hostRows(where, p.take, p.skip), prisma.host.count({ where }), prisma.host.findMany({ distinct: ['city'], select: { city: true } })]);
  const fin = can(req, 'hosts.finance');
  res.json({ rows: rows.map((r) => (fin ? r : { ...r, balance: undefined, rate: undefined })), total, cities: cities.map((c) => c.city), ...p });
}));

adminPeople.post('/hosts', requirePerm('hosts.write'), ah(async (req, res) => {
  const b = parse(hostInput.extend({ rate: z.number().min(0).max(1).optional() }), req.body);
  const { rate, ...input } = b;
  const h = await createHost(input, actorFromReq(req));
  if (rate !== undefined && can(req, 'hosts.finance')) {
    // initial rate at onboarding (no payments yet) — later changes go through the COMMISSION_CHANGE approval
    await prisma.hostCommissionTerm.create({ data: { hostId: h.id, rate, effectiveFrom: new Date(), reason: 'תנאי פתיחה', createdById: req.user!.id } });
  }
  res.json(h);
}));

adminPeople.get('/hosts/:id', requirePerm('hosts.read'), ah(async (req, res) => {
  const h = await prisma.host.findUnique({
    where: { id: req.params.id },
    include: { commissionTerms: { orderBy: { effectiveFrom: 'desc' } }, plaques: { include: { route: true } }, agreementAcceptances: { include: { agreement: true } }, documents: true, hostGroup: true },
  });
  if (!h) throw notFound();
  const fin = can(req, 'hosts.finance');
  const [subs, payouts, comm, tasks, checklist, row] = await Promise.all([
    prisma.subscription.findMany({ where: { hostId: h.id }, include: { advertiser: { include: { category: true } }, plan: true }, orderBy: { createdAt: 'desc' } }),
    fin ? prisma.payout.findMany({ where: { hostId: h.id }, orderBy: { periodMonth: 'desc' } }) : [],
    fin ? prisma.hostCommission.findMany({ where: { hostId: h.id }, orderBy: { createdAt: 'desc' }, take: 200 }) : [],
    prisma.installationTask.findMany({ where: { hostId: h.id }, include: { plaque: true, batch: true }, orderBy: { createdAt: 'desc' }, take: 100 }),
    activationChecklist(h.id),
    hostRows({ id: h.id }),
  ]);
  const { bankHolderEnc, bankNameEnc, bankBranchEnc, bankAccountEnc, ...safe } = h;
  void bankHolderEnc; void bankNameEnc; void bankBranchEnc; void bankAccountEnc;
  res.json({
    host: { ...safe, commissionTerms: fin ? h.commissionTerms : [] }, summary: fin ? row[0] : { ...row[0], balance: undefined, rate: undefined },
    joinUrl: joinUrl(h.joinCode), checklist,
    advertisers: subs.map((s) => ({ subscriptionId: s.id, advertiserId: s.advertiserId, name: s.advertiser.fullName, businessName: s.advertiser.businessName, category: s.advertiser.category.name, plan: s.plan.name, price: fin ? s.priceMonthly : undefined, status: s.status, statusLabel: SUBSCRIPTION_LABELS[s.status], since: s.activatedAt ?? s.createdAt })),
    payouts, commissions: comm, tasks,
  });
}));

adminPeople.put('/hosts/:id', requirePerm('hosts.write'), ah(async (req, res) => {
  res.json(await updateHost(req.params.id!, parse(hostInput.partial(), req.body), actorFromReq(req)));
}));
adminPeople.post('/hosts/:id/bank', requirePerm('hosts.finance'), ah(async (req, res) => {
  const b = parse(z.object({ holder: z.string().min(2).max(80), bank: z.string().min(1).max(40), branch: z.string().min(1).max(10), account: z.string().min(3).max(20) }), req.body);
  res.json(await setBank(req.params.id!, b, actorFromReq(req)));
}));
adminPeople.post('/hosts/:id/bank/reveal', requirePerm('hosts.finance'), ah(async (req, res) => {
  const b = parse(z.object({ reason: z.string().min(3).max(200) }), req.body);
  res.json(await revealBank(req.params.id!, actorFromReq(req), b.reason));
}));
adminPeople.post('/hosts/:id/commission', requirePerm('hosts.finance'), ah(async (req, res) => {
  const b = parse(z.object({ rate: z.number().min(0).max(1), effectiveFrom: z.coerce.date(), reason: z.string().min(3).max(300) }), req.body);
  res.json(await requestCommissionChange(req.params.id!, b.rate, b.effectiveFrom, b.reason, actorFromReq(req)));
}));
adminPeople.post('/hosts/:id/join-plaque', requirePerm('hosts.write'), ah(async (req, res) => {
  res.json(await createJoinPlaque(req.params.id!, actorFromReq(req)));
}));
adminPeople.post('/hosts/:id/join-code/regenerate', requirePerm('hosts.write'), ah(async (req, res) => {
  res.json(await regenerateJoinCode(req.params.id!, actorFromReq(req)));
}));
adminPeople.get('/hosts/:id/join-qr.svg', requirePerm('hosts.read'), ah(async (req, res) => {
  const h = await prisma.host.findUnique({ where: { id: req.params.id } });
  if (!h) throw notFound();
  res.type('image/svg+xml').send(await qrSvg(joinUrl(h.joinCode)));
}));
adminPeople.post('/hosts/:id/activate', requirePerm('hosts.write'), ah(async (req, res) => {
  res.json(await activateHost(req.params.id!, actorFromReq(req)));
}));
adminPeople.post('/hosts/:id/freeze', requirePerm('hosts.write'), ah(async (req, res) => {
  const b = parse(z.object({ reason: z.string().min(3).max(300) }), req.body);
  res.json(await freezeHost(req.params.id!, actorFromReq(req), b.reason));
}));
adminPeople.post('/hosts/:id/terminate', requirePerm('hosts.write'), ah(async (req, res) => {
  const b = parse(z.object({ reason: z.string().min(3).max(300) }), req.body);
  res.json(await terminateHost(req.params.id!, actorFromReq(req), b.reason));
}));
adminPeople.post('/hosts/:id/portal-link', requirePerm('hosts.write'), ah(async (req, res) => {
  const link = await magicLinkFor({ hostId: req.params.id! });
  const b = parse(z.object({ send: z.boolean().default(true) }), req.body ?? {});
  if (b.send) await notify('host_welcome', await recipientForHost(req.params.id!), { link }, { sentById: req.user!.id, immediate: true });
  await audit(prisma, actorFromReq(req), 'Host', req.params.id!, 'host.portal_link', { after: { sent: b.send } });
  res.json({ link });
}));
adminPeople.get('/hosts/:id/portal-preview', requirePerm('hosts.read'), ah(async (req, res) => {
  res.json(await hostPortal(req.params.id!)); // exactly what the host sees (restricted DTO)
}));
adminPeople.post('/hosts/:id/agreement', requirePerm('hosts.write'), ah(async (req, res) => {
  const b = parse(z.object({ agreementId: z.string() }), req.body);
  const ag = await prisma.agreement.findUnique({ where: { id: b.agreementId } });
  if (!ag || ag.type !== 'HOST') throw badRequest('הסכם לא תקין');
  const r = await prisma.agreementAcceptance.create({ data: { agreementId: ag.id, hostId: req.params.id!, hash: ag.hash, ip: null, userAgent: 'ADMIN_RECORDED' } });
  await audit(prisma, actorFromReq(req), 'Host', req.params.id!, 'host.agreement_recorded', { after: { version: ag.version } });
  res.json(r);
}));
adminPeople.post('/hosts/bulk', requirePerm('messages.bulk'), ah(async (req, res) => {
  const b = parse(z.object({ ids: z.array(z.string()).min(1).max(500), body: z.string().min(2).max(1000) }), req.body);
  let sent = 0;
  for (const id of b.ids) {
    await notify('manual', await recipientForHost(id), { body: b.body }, { sentById: req.user!.id, bodyOverride: b.body });
    sent++;
  }
  await audit(prisma, actorFromReq(req), 'Host', '*', 'host.bulk_message', { after: { count: sent } });
  res.json({ sent });
}));

// ───────────── Advertisers ─────────────
adminPeople.get('/advertisers', requirePerm('advertisers.read'), ah(async (req, res) => {
  const q = parse(z.object({ q: z.string().optional(), status: z.string().optional(), hostId: z.string().optional(), categoryId: z.string().optional(), planId: z.string().optional(), export: z.string().optional() }), req.query);
  const where: Record<string, unknown> = {};
  if (q.categoryId) where.categoryId = q.categoryId;
  const subWhere: Record<string, unknown> = {};
  if (q.status) subWhere.status = q.status;
  if (q.hostId) subWhere.hostId = q.hostId;
  if (q.planId) subWhere.planId = q.planId;
  if (Object.keys(subWhere).length) where.subscriptions = { some: subWhere };
  if (q.q) {
    const ph = normalizePhone(q.q);
    where.OR = [{ fullName: { contains: q.q, mode: 'insensitive' } }, { businessName: { contains: q.q, mode: 'insensitive' } }, { advCode: { contains: q.q.toUpperCase() } }, ...(ph ? [{ phone: ph }] : [])];
  }
  const p = page(req.query);
  const take = q.export ? 50_000 : p.take;
  const [ads, total] = await Promise.all([
    prisma.advertiser.findMany({
      where, orderBy: { createdAt: 'desc' }, take, skip: q.export ? 0 : p.skip,
      include: { category: true, subscriptions: { orderBy: { createdAt: 'desc' }, take: 1, include: { host: true, plan: true } }, card: { select: { slug: true, status: true } } },
    }),
    prisma.advertiser.count({ where }),
  ]);
  const ids = ads.map((a) => a.id);
  const since = new Date(Date.now() - 30 * 864e5);
  const [scans, clicks, failed] = await Promise.all([
    prisma.activityDaily.groupBy({ by: ['advertiserId'], where: { advertiserId: { in: ids }, date: { gte: since } }, _sum: { scans: true, visitsPlaque: true, visitsShare: true, visitsDirect: true } }),
    prisma.contactClick.groupBy({ by: ['advertiserId'], where: { advertiserId: { in: ids }, at: { gte: since } }, _count: true }),
    prisma.payment.groupBy({ by: ['advertiserId'], where: { advertiserId: { in: ids }, status: 'FAILED' }, _count: true }),
  ]);
  const rows = ads.map((a) => {
    const s = a.subscriptions[0];
    const act = scans.find((x) => x.advertiserId === a.id)?._sum;
    return {
      id: a.id, advCode: a.advCode, fullName: a.fullName, businessName: a.businessName, phone: a.phone, category: a.category.name,
      host: s?.host?.businessName ?? null, hostId: s?.hostId ?? null, plan: s?.plan.name ?? null, price: s?.priceMonthly ?? null,
      status: s?.status ?? null, statusLabel: s ? SUBSCRIPTION_LABELS[s.status] : 'ללא מנוי', joinedAt: a.createdAt, nextChargeDate: s?.nextChargeDate ?? null,
      scans30: act?.scans ?? 0, visits30: (act?.visitsPlaque ?? 0) + (act?.visitsShare ?? 0) + (act?.visitsDirect ?? 0), clicks30: clicks.find((c) => c.advertiserId === a.id)?._count ?? 0, failedPayments: failed.find((f) => f.advertiserId === a.id)?._count ?? 0,
      card: a.card,
    };
  });
  if (q.export) {
    if (!can(req, 'data.export')) throw badRequest('אין הרשאת ייצוא');
    await audit(prisma, actorFromReq(req), 'Advertiser', '*', 'export', { after: { count: rows.length } });
    return sendCsv(res, 'advertisers.csv', rows.map(({ card, ...r }) => ({ ...r, price: r.price ? r.price / 100 : '', card: card?.slug ?? '' })));
  }
  res.json({ rows, total, ...p });
}));

/** Pending join requests (drafts awaiting host / payment) — spec p.33. */
adminPeople.get('/requests', requirePerm('advertisers.read'), ah(async (req, res) => {
  const status = String(req.query.status ?? '');
  const drafts = await prisma.registrationDraft.findMany({
    where: status ? { status: status as never } : { status: { in: ['IN_PROGRESS', 'PENDING_HOST', 'HOST_APPROVED', 'HOST_REJECTED', 'PAYMENT_FAILED'] as never[] } },
    include: { host: true, category: true, plan: true, approvals: { orderBy: { createdAt: 'desc' }, take: 1 } },
    orderBy: { lastActivityAt: 'desc' }, take: 300,
  });
  res.json(drafts.map((d) => ({
    id: d.id, status: d.status, step: d.step, fullName: d.fullName, businessName: d.businessName, phone: d.phone, category: d.category?.name ?? d.otherText,
    host: d.host?.businessName, hostId: d.hostId, plan: d.plan?.name, price: d.priceMonthly, lastActivityAt: d.lastActivityAt, createdAt: d.createdAt,
    approval: d.approvals[0] ? { sentAt: d.approvals[0].createdAt, expiresAt: d.approvals[0].expiresAt, decision: d.approvals[0].decision, reminders: d.approvals[0].reminders, reason: d.approvals[0].reason } : null,
  })));
}));
adminPeople.post('/requests/:id/remind-host', requirePerm('advertisers.write'), ah(async (req, res) => {
  const d = await prisma.registrationDraft.findUnique({ where: { id: req.params.id } });
  if (!d) throw notFound();
  // raw tokens are never stored, so a reminder re-issues a fresh link and invalidates the old one
  await sendHostApproval(d.id, { actor: actorFromReq(req) });
  res.json({ ok: true });
}));
adminPeople.post('/requests/:id/override-host', requirePerm('terms.approve'), ah(async (req, res) => {
  const b = parse(z.object({ reason: z.string().min(3).max(300) }), req.body);
  res.json(await adminApproveWithoutHost(req.params.id!, actorFromReq(req), b.reason));
}));
adminPeople.post('/requests/:id/resume-link', requirePerm('advertisers.write'), ah(async (req, res) => {
  const d = await prisma.registrationDraft.findUnique({ where: { id: req.params.id } });
  if (!d?.resumeTokenEnc || !d.phone) throw badRequest('אין קישור המשך זמין');
  const link = resumeUrl(decryptField(d.resumeTokenEnc)!);
  await notify('registration_reminder', { type: 'PHONE', phone: d.whatsapp ?? d.phone }, { name: d.fullName ?? '', link }, { sentById: req.user!.id, consent: true, immediate: true, channel: 'WHATSAPP' });
  await audit(prisma, actorFromReq(req), 'RegistrationDraft', d.id, 'draft.resume_link_sent', {});
  res.json({ ok: true });
}));

adminPeople.get('/advertisers/:id', requirePerm('advertisers.read'), ah(async (req, res) => {
  const a = await prisma.advertiser.findUnique({
    where: { id: req.params.id },
    include: {
      category: true, card: { include: { versions: { orderBy: { version: 'desc' }, take: 20 } } },
      subscriptions: { include: { host: true, plan: true, events: { orderBy: { at: 'desc' }, take: 50 } }, orderBy: { createdAt: 'desc' } },
      assignments: { include: { plaque: { include: { route: true } }, host: true }, orderBy: { startedAt: 'desc' } },
      agreementAcceptances: { include: { agreement: true } },
    },
  });
  if (!a) throw notFound();
  const fin = can(req, 'finance.read');
  const [payments, notifications, tracking, stats] = await Promise.all([
    fin ? prisma.payment.findMany({ where: { advertiserId: a.id }, include: { documents: true, refunds: true }, orderBy: { createdAt: 'desc' } }) : [],
    prisma.notification.findMany({ where: { recipientType: 'ADVERTISER', recipientId: a.id }, orderBy: { createdAt: 'desc' }, take: 50 }),
    plaqueTracking(a.id), advertiserStats(a.id, 30),
  ]);
  const advertiser = { ...a, subscriptions: a.subscriptions.map(({ paymentToken, ...sub }) => ({ ...sub, hasPaymentMethod: !!paymentToken })) };
  res.json({ advertiser, payments, notifications, tracking, stats, home: await advertiserHome(a.id).catch(() => null) });
}));

adminPeople.put('/advertisers/:id', requirePerm('advertisers.write'), ah(async (req, res) => {
  const b = parse(z.object({ fullName: z.string().min(2).max(80).optional(), businessName: z.string().min(2).max(120).optional(), email: z.string().email().nullable().optional(), whatsapp: z.string().optional(), categoryId: z.string().optional(), notes: z.string().max(2000).nullable().optional(), contactConsent: z.boolean().optional() }), req.body);
  const before = await prisma.advertiser.findUnique({ where: { id: req.params.id } });
  if (!before) throw notFound();
  const data: Record<string, unknown> = { ...b };
  if (b.whatsapp) {
    const w = normalizePhone(b.whatsapp);
    if (!w) throw badRequest('מספר וואטסאפ לא תקין');
    data.whatsapp = w;
  }
  const a = await prisma.advertiser.update({ where: { id: before.id }, data });
  await audit(prisma, actorFromReq(req), 'Advertiser', a.id, 'advertiser.update', { before, after: data });
  res.json(a);
}));
adminPeople.post('/advertisers/:id/phone', requirePerm('advertisers.write'), ah(async (req, res) => {
  const b = parse(z.object({ phone: z.string(), whatsappToo: z.boolean().default(true) }), req.body);
  res.json(await changePhone(req.params.id!, b.phone, actorFromReq(req), { whatsappToo: b.whatsappToo }));
}));
// Privacy requests (spec slide 82): export what we hold; erasure only after a second person's approval.
adminPeople.get('/advertisers/:id/privacy-export', requirePerm('advertisers.write'), ah(async (req, res) => {
  const { exportAdvertiserData } = await import('../../domain/privacy.js');
  res.setHeader('Content-Disposition', `attachment; filename="privacy-${req.params.id}.json"`);
  res.json(await exportAdvertiserData(req.params.id!, actorFromReq(req)));
}));
adminPeople.post('/advertisers/:id/privacy-erase', requirePerm('advertisers.write'), ah(async (req, res) => {
  const b = parse(z.object({ reason: z.string().trim().min(5).max(500) }), req.body);
  const { requestErasure } = await import('../../domain/privacy.js');
  res.json(await requestErasure(req.params.id!, b.reason, actorFromReq(req)));
}));
adminPeople.put('/advertisers/:id/card', requirePerm('advertisers.write'), ah(async (req, res) => {
  const b = parse(z.object({ data: cardDataSchema, template: z.enum(['CLASSIC', 'BOLD', 'WARM']).optional() }), req.body);
  res.json(await updateCard(req.params.id!, b.data, b.template, actorFromReq(req), 'ADMIN'));
}));
adminPeople.post('/advertisers/:id/card/status', requirePerm('advertisers.write'), ah(async (req, res) => {
  const b = parse(z.object({ status: z.enum(['ACTIVE', 'INACTIVE']), reason: z.string().min(3).max(300) }), req.body);
  const c = await prisma.digitalCard.findUnique({ where: { advertiserId: req.params.id } });
  if (!c) throw notFound('אין כרטיס ביקור למפרסם');
  res.json(await setCardStatus(c.id, b.status, actorFromReq(req), b.reason));
}));
/** Create a card for a PLUS advertiser who has none. Idempotent: a repeated click returns the same card. */
adminPeople.post('/advertisers/:id/card', requirePerm('advertisers.write'), ah(async (req, res) => {
  const c = await createCardForAdvertiser(req.params.id!, actorFromReq(req));
  res.json({ id: c.id, slug: c.slug, url: cardUrl(c.slug), status: c.status });
}));

// ───── Digital cards (control center "כרטיסי ביקור") ─────
adminPeople.get('/cards', requirePerm('advertisers.read'), ah(async (req, res) => {
  const q = parse(z.object({ q: z.string().trim().max(100).optional(), status: z.enum(['DRAFT', 'ACTIVE', 'INACTIVE']).optional().or(z.literal('')), plan: z.enum(['BASIC', 'PLUS', 'PREMIUM']).optional().or(z.literal('')), visibility: z.enum(['public', 'hidden']).optional().or(z.literal('')), categoryId: z.string().max(40).regex(/^[a-z0-9]*$/i).optional(), sort: z.enum(CARD_SORTS).optional().or(z.literal('')), group: z.enum(['1', '']).optional() }), req.query);
  const p = page(req.query);
  res.json({ ...(await listCards({ q: q.q || undefined, status: q.status || undefined, plan: q.plan || undefined, visibility: q.visibility || undefined, categoryId: q.categoryId || undefined, sort: q.sort || undefined, group: q.group === '1', take: p.take, skip: p.skip })), ...p });
}));
/**
 * Share QR of the card's permanent link (gallery and download). SVG by default, PNG with ?format=png. Issued only while
 * the card is public (cardVisibility, the same rule as the public page): a hidden, draft or disabled card has no share
 * QR (409). Staff still preview such a card through /c/<slug>?preview=1; the physical plaque QR is a separate code.
 */
adminPeople.get('/cards/:id/qr', requirePerm('advertisers.read'), ah(async (req, res) => {
  const q = parse(z.object({ format: z.enum(['svg', 'png']).optional(), download: z.enum(['1']).optional() }), req.query);
  const c = await prisma.digitalCard.findUnique({ where: { id: req.params.id }, select: { slug: true, status: true, advertiserId: true } });
  if (!c) throw notFound('הכרטיס לא נמצא');
  if (!(await cardVisibility(c)).isPublic) throw conflict('הכרטיס אינו מפורסם, ולכן אין לו QR לשיתוף');
  const url = cardUrl(c.slug);
  res.setHeader('Cache-Control', 'private, no-cache'); // visibility can change at any moment: always revalidate
  if (q.download) res.setHeader('Content-Disposition', `attachment; filename="card-${c.slug.replace(/[^a-z0-9-]/g, '')}-qr.${q.format ?? 'svg'}"`);
  if (q.format === 'png') return res.type('png').send(await QRCode.toBuffer(url, { type: 'png', errorCorrectionLevel: 'M', margin: 2, width: 1024 }));
  res.type('image/svg+xml').send(await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#18181b', light: '#ffffff' } }));
}));
async function cardDetail(id: string) {
  const c = await prisma.digitalCard.findUnique({
    where: { id },
    include: { versions: { orderBy: { version: 'desc' }, take: 20 }, advertiser: { include: { category: { include: { icons: { where: { isCurrent: true } } } }, subscriptions: { orderBy: { createdAt: 'desc' }, include: { plan: true, host: true } } } } },
  });
  if (!c) throw notFound('הכרטיס לא נמצא');
  const live = c.advertiser.subscriptions.filter((s) => !['CANCELLED', 'REJECTED'].includes(s.status));
  const sub = live[0] ?? c.advertiser.subscriptions[0];
  const v = await cardVisibility(c);
  const d = c.data as Record<string, any>;
  const since = new Date(Date.now() - 30 * 864e5);
  const act = await prisma.activityDaily.aggregate({ where: { advertiserId: c.advertiserId, date: { gte: since } }, _sum: { scans: true, visitsPlaque: true, visitsShare: true, visitsDirect: true } });
  const clicks = await prisma.contactClick.count({ where: { advertiserId: c.advertiserId, at: { gte: since } } });
  // The physical plaque (its own permanent QR, routed by the business rules) is distinct from the card's share link.
  const asg = await prisma.plaqueAssignment.findFirst({ where: { advertiserId: c.advertiserId, endedAt: null }, orderBy: { startedAt: 'desc' }, include: { plaque: { include: { route: true } }, host: true } });
  return {
    id: c.id, slug: c.slug, url: cardUrl(c.slug), status: c.status, statusLabel: v.label, isPublic: v.isPublic, visibilityReason: v.reason,
    template: c.template, data: d, version: c.version, createdAt: c.createdAt, updatedAt: c.updatedAt, publishedAt: c.publishedAt,
    versions: c.versions.map((x) => ({ version: x.version, source: x.source, createdAt: x.createdAt })),
    imageUrl: d.imageKind && d.imageKind !== 'ICON' && d.imageFileId ? signedFileUrl(d.imageFileId, 3600) : null, iconSvg: c.advertiser.category.icons[0]?.svg ?? null,
    advertiser: { id: c.advertiserId, fullName: c.advertiser.fullName, businessName: c.advertiser.businessName, advCode: c.advertiser.advCode, category: c.advertiser.category.name },
    plan: sub?.plan.code ?? null, planName: sub?.plan.name ?? null, subscriptionStatus: sub?.status ?? null, hostName: sub?.host?.businessName ?? null,
    editable: !!sub && !!((sub.plan.features ?? {}) as Record<string, boolean>).card,
    plaque: asg ? { id: asg.plaque.id, code: asg.plaque.code, physicalStatus: asg.plaque.physicalStatus, routeStatus: asg.plaque.route?.status ?? null, hostName: asg.host.businessName } : null,
    stats30: { scans: act._sum.scans ?? 0, visitsPlaque: act._sum.visitsPlaque ?? 0, visitsShare: (act._sum.visitsShare ?? 0) + (act._sum.visitsDirect ?? 0), clicks },
  };
}
adminPeople.get('/cards/:id', requirePerm('advertisers.read'), ah(async (req, res) => res.json(await cardDetail(req.params.id!))));
adminPeople.put('/cards/:id', requirePerm('advertisers.write'), ah(async (req, res) => {
  const b = parse(z.object({ data: cardDataSchema, template: z.enum(['CLASSIC', 'BOLD', 'WARM']).optional() }), req.body);
  const c = await prisma.digitalCard.findUnique({ where: { id: req.params.id } });
  if (!c) throw notFound('הכרטיס לא נמצא');
  // phone / WhatsApp change only through the verified phone-change flow on the advertiser record
  const cur = c.data as Record<string, unknown>;
  await updateCard(c.advertiserId, { ...b.data, phone: cur.phone as string, whatsapp: cur.whatsapp as string, imageKind: (cur.imageKind ?? 'ICON') as never, imageFileId: (cur.imageFileId ?? null) as string | null }, b.template, actorFromReq(req), 'ADMIN');
  res.json(await cardDetail(c.id));
}));
adminPeople.post('/cards/:id/status', requirePerm('advertisers.write'), ah(async (req, res) => {
  const b = parse(z.object({ status: z.enum(['ACTIVE', 'INACTIVE']), reason: z.string().trim().min(3).max(300) }), req.body);
  await setCardStatus(req.params.id!, b.status, actorFromReq(req), b.reason);
  res.json(await cardDetail(req.params.id!));
}));
const cardUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
adminPeople.post('/cards/:id/image', requirePerm('advertisers.write'), cardUpload.single('file'), ah(async (req, res) => {
  const kind = parse(z.object({ kind: z.enum(['LOGO', 'PHOTO', 'ICON']) }), req.body).kind;
  const c = await prisma.digitalCard.findUnique({ where: { id: req.params.id } });
  if (!c) throw notFound('הכרטיס לא נמצא');
  let fileId: string | null = null;
  if (kind !== 'ICON') {
    if (!req.file) throw badRequest('לא נבחר קובץ');
    const out = await processImage(req.file.buffer, req.file.mimetype, parseCrop(req.body.crop));
    fileId = (await saveFile(out, { kind: kind === 'LOGO' ? 'LOGO' : 'CARD_IMAGE', mime: 'image/webp', ext: 'webp', isPublic: true, ownerType: 'ADVERTISER', ownerId: c.advertiserId, createdById: req.user!.id })).id;
  }
  await updateCard(c.advertiserId, { ...(c.data as Record<string, unknown>), imageKind: kind, imageFileId: fileId } as never, undefined, actorFromReq(req), 'ADMIN');
  await prisma.advertiser.update({ where: { id: c.advertiserId }, data: { imageKind: kind, imageFileId: fileId } });
  res.json(await cardDetail(c.id));
}));
adminPeople.post('/advertisers/:id/portal-link', requirePerm('advertisers.write'), ah(async (req, res) => {
  const link = await magicLinkFor({ advertiserId: req.params.id! });
  await notify('welcome', await recipientForAdvertiser(req.params.id!), { link, name: '' }, { sentById: req.user!.id, immediate: true, bodyOverride: `קישור כניסה לאזור האישי ב-Trust Match: ${link}` });
  await audit(prisma, actorFromReq(req), 'Advertiser', req.params.id!, 'advertiser.portal_link', {});
  res.json({ ok: true });
}));
adminPeople.post('/advertisers/:id/add-host', requirePerm('advertisers.terms'), ah(async (req, res) => {
  const b = parse(z.object({ hostId: z.string(), planId: z.string(), price: z.number().int().positive(), joinFee: z.number().int().min(0) }), req.body);
  res.json(await addHost(req.params.id!, b.hostId, b.planId, b.price, b.joinFee, actorFromReq(req)));
}));
adminPeople.post('/advertisers/bulk', requirePerm('messages.bulk'), ah(async (req, res) => {
  const b = parse(z.object({ ids: z.array(z.string()).min(1).max(1000), body: z.string().min(2).max(1000), marketing: z.boolean().default(false) }), req.body);
  let sent = 0, skipped = 0;
  for (const id of b.ids) {
    const r = await notify('manual', await recipientForAdvertiser(id), { body: b.body }, { sentById: req.user!.id, bodyOverride: b.body, consent: b.marketing ? undefined : true });
    if (r && 'status' in r && r.status === 'SKIPPED_NO_CONSENT') skipped++;
    else sent++;
  }
  await audit(prisma, actorFromReq(req), 'Advertiser', '*', 'advertiser.bulk_message', { after: { sent, skipped, marketing: b.marketing } });
  res.json({ sent, skipped });
}));

// ───────────── Subscriptions (terms) ─────────────
adminPeople.post('/subscriptions/:id/:action', requirePerm('advertisers.write'), ah(async (req, res) => {
  const actor = actorFromReq(req);
  const id = req.params.id!;
  const body = req.body ?? {};
  const needsTerms = ['plan', 'benefit', 'transfer', 'billing-day', 'special-terms'];
  if (needsTerms.includes(req.params.action!) && !can(req, 'advertisers.terms')) throw badRequest('אין הרשאה לשינוי תנאים');
  switch (req.params.action) {
    case 'cancel': return res.json(await cancelSubscription(id, actor, parse(z.object({ reason: z.string().min(3).max(300) }), body).reason));
    case 'freeze': return res.json(await freezeSubscription(id, actor, parse(z.object({ reason: z.string().min(3).max(300) }), body).reason));
    case 'reactivate': return res.json(await reactivateSubscription(id, actor));
    case 'plan': {
      const b = parse(z.object({ planId: z.string(), price: z.number().int().positive().optional() }), body);
      return res.json(await changePlan(id, b.planId, actor, { price: b.price }));
    }
    case 'benefit': {
      const b = parse(z.object({ benefit: z.object({ description: z.string().min(2).max(300), price: z.number().int().min(0).optional() }).nullable() }), body);
      return res.json(await setBenefit(id, b.benefit, actor));
    }
    case 'transfer': return res.json(await transferHost(id, parse(z.object({ hostId: z.string() }), body).hostId, actor));
    case 'billing-day': return res.json(await changeBillingDay(id, parse(z.object({ day: z.union([z.literal(1), z.literal(15)]) }), body).day, actor));
    case 'special-terms': {
      const b = parse(z.object({ specialTerms: z.string().max(1000).nullable() }), body);
      const s = await prisma.subscription.update({ where: { id }, data: { specialTerms: b.specialTerms } });
      await audit(prisma, actor, 'Subscription', id, 'subscription.special_terms', { after: b });
      return res.json(s);
    }
    default: throw notFound('פעולה לא מוכרת');
  }
}));

adminPeople.get('/registration-settings', requirePerm('advertisers.read'), ah(async (_req, res) => {
  res.json({ adminOverrideHostApproval: await getSetting('approvals.adminOverrideHostApproval') });
}));
