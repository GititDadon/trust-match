// Advertiser personal area (/api/me) and host personal area (/api/host, read-only DTO).
// Identity comes only from the session — there is no id parameter anywhere in these routes.
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../db.js';
import { ah, parse } from '../lib/http.js';
import { requireKind } from '../auth/session.js';
import { actorFromReq } from '../lib/audit.js';
import * as portal from '../domain/portal.js';
import { updateCard, cardDataSchema, cardUrl, cardVisibility } from '../domain/cards.js';
import { changePhone, changePlan, requestCancellation, currentSubscription } from '../domain/subscriptions.js';
import { issueOtp, verifyOtp } from '../auth/otp.js';
import { normalizePhone } from '../lib/phone.js';
import { badRequest, forbidden, notFound, unauthorized } from '../lib/errors.js';
import { parseCrop, processImage } from './registration.js';
import { saveFile } from '../providers/storage.js';
import { createTask } from '../domain/alerts.js';
import { signPayload } from '../lib/crypto.js';
import { ai } from '../ai/provider.js';

export const meRouter = Router();
meRouter.use(requireKind('ADVERTISER'));
const adv = (req: Express.Request) => req.user!.advertiserId!;

meRouter.get('/home', ah(async (req, res) => res.json(await portal.advertiserHome(adv(req)))));
meRouter.get('/tracking', ah(async (req, res) => res.json(await portal.plaqueTracking(adv(req)))));
meRouter.get('/stats', ah(async (req, res) => {
  const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
  const q = parse(z.object({ days: z.coerce.number().int().min(1).max(366).default(30), from: day.optional(), to: day.optional() })
    .refine((v) => !v.from || !v.to || (Date.parse(v.to) >= Date.parse(v.from) && Date.parse(v.to) - Date.parse(v.from) <= 366 * 864e5), { message: 'טווח תאריכים לא תקין (עד שנה)' })
    .refine((v) => !!v.from === !!v.to, { message: 'יש לבחור תאריך התחלה וסיום' }), req.query);
  res.json(await portal.advertiserStats(adv(req), q.days, q.from, q.to));
}));
meRouter.get('/subscription', ah(async (req, res) => res.json(await portal.advertiserSubscription(adv(req)))));

meRouter.get('/card', ah(async (req, res) => {
  const a = await prisma.advertiser.findUniqueOrThrow({ where: { id: adv(req) }, include: { card: true, category: true } });
  const s = await currentSubscription(a.id);
  const f = (s?.plan.features ?? {}) as Record<string, boolean>;
  const subs = await prisma.subscription.findMany({ where: { advertiserId: a.id, status: { notIn: ['CANCELLED', 'REJECTED'] } } });
  const vis = a.card ? await cardVisibility(a.card) : null;
  // Activity on the card, separated by where visitors came from (plaque scan vs. shared link), per plan features.
  let stats = null as null | Record<string, number | null>;
  if (a.card) {
    const since = new Date(Date.now() - 30 * 864e5);
    const agg = await prisma.activityDaily.aggregate({ where: { advertiserId: a.id, date: { gte: since } }, _sum: { scans: true, visitsPlaque: true, visitsShare: true, visitsDirect: true } });
    const clicks = f.stats_clicks ? await prisma.contactClick.count({ where: { advertiserId: a.id, at: { gte: since } } }) : null;
    stats = {
      scans: f.stats_scans ? agg._sum.scans ?? 0 : null,
      visitsPlaque: f.stats_visits ? agg._sum.visitsPlaque ?? 0 : null,
      visitsShare: f.stats_visits ? (agg._sum.visitsShare ?? 0) + (agg._sum.visitsDirect ?? 0) : null,
      clicks,
    };
  }
  res.json({
    editable: !!f.edit_card,
    plan: s?.plan.code,
    card: a.card ? { slug: a.card.slug, url: cardUrl(a.card.slug), template: a.card.template, status: a.card.status, statusLabel: vis!.label, isPublic: vis!.isPublic, visibilityReason: vis!.reason, data: a.card.data, version: a.card.version, createdAt: a.card.createdAt, updatedAt: a.card.updatedAt } : null,
    stats,
    basic: { fullName: a.fullName, businessName: a.businessName, phone: a.phone, whatsapp: a.whatsapp, email: a.email, serviceAreas: a.serviceAreas, address: a.address },
  });
}));

// Privacy: the advertiser downloads everything the system holds about them (spec slide 82).
meRouter.get('/privacy-export', ah(async (req, res) => {
  const { exportAdvertiserData } = await import('../domain/privacy.js');
  res.setHeader('Content-Disposition', 'attachment; filename="my-data.json"');
  res.json(await exportAdvertiserData(adv(req), actorFromReq(req)));
}));

meRouter.put('/card', ah(async (req, res) => {
  const s = await currentSubscription(adv(req));
  if (!((s?.plan.features ?? {}) as Record<string, boolean>).edit_card) throw forbidden('עריכת כרטיס זמינה במסלול PLUS');
  const b = parse(z.object({ data: cardDataSchema, template: z.enum(['CLASSIC', 'BOLD', 'WARM']).optional() }), req.body);
  const cur = await prisma.digitalCard.findUnique({ where: { advertiserId: adv(req) } });
  // phone/whatsapp on the card can only change through the verified phone-change flow
  const curData = (cur?.data ?? {}) as Record<string, unknown>;
  // phone/WhatsApp and the image are server-controlled (verified phone flow / image upload endpoint), never from the body
  const data = { ...b.data, phone: curData.phone as string, whatsapp: curData.whatsapp as string, imageKind: (curData.imageKind ?? 'ICON') as never, imageFileId: (curData.imageFileId ?? null) as string | null };
  const u = await updateCard(adv(req), data, b.template, actorFromReq(req), 'USER');
  res.json({ ok: true, version: u.version, url: cardUrl(u.slug), updatedAt: u.updatedAt });
}));

/** BASIC (and PLUS): contact & redirect details only — never host/terms. */
meRouter.put('/details', ah(async (req, res) => {
  const b = parse(z.object({ fullName: z.string().trim().min(2).max(80), businessName: z.string().trim().min(1).max(100), email: z.string().email().max(120).optional().or(z.literal('')), serviceAreas: z.array(z.string().max(60)).max(15).optional(), address: z.string().max(200).optional() }), req.body);
  const before = await prisma.advertiser.findUniqueOrThrow({ where: { id: adv(req) } });
  await prisma.advertiser.update({ where: { id: adv(req) }, data: { fullName: b.fullName, businessName: b.businessName, email: b.email || null, serviceAreas: b.serviceAreas as never, address: b.address } });
  const { audit } = await import('../lib/audit.js');
  await audit(prisma, actorFromReq(req), 'Advertiser', adv(req), 'advertiser.details_update', { before, after: b });
  res.json({ ok: true });
}));

meRouter.post('/card/improve', ah(async (req, res) => {
  const b = parse(z.object({ description: z.string().max(500) }), req.body);
  const a = await prisma.advertiser.findUniqueOrThrow({ where: { id: adv(req) }, include: { category: true, card: true } });
  const d = (a.card?.data ?? {}) as Record<string, any>;
  const out = await ai().cardContent({ fullName: a.fullName, businessName: a.businessName, category: a.category.name, services: d.services ?? [], audience: [], unique: [], freeText: b.description });
  const { factFilter } = await import('../ai/provider.js');
  const f = factFilter(out.description, JSON.stringify({ ...d, text: b.description }));
  await prisma.aiJob.create({ data: { kind: 'CARD_CONTENT', provider: ai().name, model: ai().model, input: { description: b.description } as never, output: { suggestion: f.text, flagged: f.flagged } as never, status: 'SUCCEEDED', actorKey: `adv:${a.id}` } });
  res.json({ suggestion: f.text || b.description, flagged: f.flagged });
}));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
meRouter.post('/card/image', upload.single('file'), ah(async (req, res) => {
  const kind = parse(z.object({ kind: z.enum(['LOGO', 'PHOTO', 'ICON']) }), req.body).kind;
  const sub = await currentSubscription(adv(req));
  if (!((sub?.plan.features ?? {}) as Record<string, boolean>).edit_card) throw forbidden('עריכת כרטיס זמינה במסלול PLUS');
  const card = await prisma.digitalCard.findUnique({ where: { advertiserId: adv(req) } });
  if (!card) throw notFound();
  let fileId: string | null = null;
  if (kind !== 'ICON') {
    if (!req.file) throw badRequest('לא נבחר קובץ');
    const out = await processImage(req.file.buffer, req.file.mimetype, parseCrop(req.body.crop));
    const f = await saveFile(out, { kind: kind === 'LOGO' ? 'LOGO' : 'CARD_IMAGE', mime: 'image/webp', ext: 'webp', isPublic: true, ownerType: 'ADVERTISER', ownerId: adv(req) });
    fileId = f.id;
  }
  const data = { ...(card.data as Record<string, unknown>), imageKind: kind, imageFileId: fileId };
  await updateCard(adv(req), data as never, undefined, actorFromReq(req), 'USER');
  await prisma.advertiser.update({ where: { id: adv(req) }, data: { imageKind: kind, imageFileId: fileId } });
  res.json({ ok: true, url: fileId ? `/files/${fileId}` : null });
}));

// Phone change: OTP to the NEW number, then immediate destination update.
meRouter.post('/phone/request', ah(async (req, res) => {
  const b = parse(z.object({ phone: z.string().max(20) }), req.body);
  const phone = normalizePhone(b.phone);
  if (!phone) throw badRequest('מספר לא תקין');
  const r = await issueOtp(phone, 'PHONE_CHANGE', { send: true, meta: { advertiserId: adv(req) } });
  res.json({ sent: true, resendSeconds: r.resendSeconds });
}));
meRouter.post('/phone/verify', ah(async (req, res) => {
  const b = parse(z.object({ phone: z.string().max(20), code: z.string().regex(/^\d{4,8}$/), whatsappToo: z.boolean().default(true) }), req.body);
  const phone = normalizePhone(b.phone);
  if (!phone) throw badRequest('מספר לא תקין');
  const r = await verifyOtp(phone, 'PHONE_CHANGE', b.code);
  if (!r.ok || r.meta?.advertiserId !== adv(req)) throw unauthorized('הקוד שגוי או שפג תוקפו');
  res.json(await changePhone(adv(req), phone, actorFromReq(req), { whatsappToo: b.whatsappToo }));
}));

meRouter.post('/upgrade', ah(async (req, res) => {
  const b = parse(z.object({ planId: z.string() }), req.body);
  const s = await currentSubscription(adv(req));
  if (!s) throw notFound();
  res.json(await changePlan(s.id, b.planId, actorFromReq(req), { selfService: true }));
}));

meRouter.post('/cancel-request', ah(async (req, res) => {
  const b = parse(z.object({ reason: z.string().max(500).optional() }), req.body);
  res.json(await requestCancellation(adv(req), b.reason, actorFromReq(req)));
}));

meRouter.post('/support', ah(async (req, res) => {
  const b = parse(z.object({ subject: z.string().min(2).max(120), message: z.string().min(2).max(2000) }), req.body);
  await createTask({ type: 'SUPPORT', title: `פנייה ממפרסם: ${b.subject}`, details: b.message, entityType: 'Advertiser', entityId: adv(req) });
  res.json({ ok: true });
}));

meRouter.post('/payment-method', ah(async (req, res) => {
  const s = await currentSubscription(adv(req));
  if (!s) throw notFound();
  const debt = await prisma.payment.findFirst({ where: { subscriptionId: s.id, status: { in: ['FAILED', 'UNKNOWN'] } } });
  const target = debt ?? (await prisma.payment.findFirst({ where: { subscriptionId: s.id }, orderBy: { createdAt: 'desc' } }));
  if (!target) throw notFound();
  res.json({ hostedUrl: `/sandbox/pay/${signPayload({ p: target.id, r: '/me/subscription', mode: 'update' }, 30 * 60)}` });
}));

meRouter.get('/documents/:id', ah(async (req, res) => {
  const d = await prisma.accountingDocument.findUnique({ where: { id: req.params.id }, include: { payment: true } });
  if (!d || d.payment?.advertiserId !== adv(req)) throw notFound(); // ownership check
  res.type('html').send(d.html ?? '');
}));

// ─────────────────────────── host ───────────────────────────
export const hostRouter = Router();
hostRouter.use(requireKind('HOST'));
hostRouter.get('/dashboard', ah(async (req, res) => {
  const dto = await portal.hostPortal(req.user!.hostId!);
  // defensive: only whitelisted keys leave the server
  res.json(Object.fromEntries(portal.HOST_DTO_KEYS.map((k) => [k, (dto as unknown as Record<string, unknown>)[k]])));
}));
hostRouter.post('/support', ah(async (req, res) => {
  const b = parse(z.object({ subject: z.string().min(2).max(120), message: z.string().min(2).max(2000) }), req.body);
  await createTask({ type: 'SUPPORT', title: `פנייה ממארח: ${b.subject}`, details: b.message, entityType: 'Host', entityId: req.user!.hostId! });
  res.json({ ok: true });
}));
