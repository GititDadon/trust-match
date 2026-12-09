// Public, unauthenticated surface: /q (QR), /j (join), /a (host approval), /m (magic link), /c (card), files, webhooks,
// sandbox hosted payment. Rate-limited; no account required for end customers.
import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../db.js';
import { ah, clientIp, parse } from '../lib/http.js';
import { resolvePlaque } from '../domain/routing.js';
import { recordClick, recordScan, recordVisit } from '../domain/events.js';
import { cardPage, fallbackPage, neutralPage, vcard } from '../views/pages.js';
import { cardVisibility } from '../domain/cards.js';
import { getSetting } from '../lib/settings.js';
import { startFromJoin, payWithToken, findDraft } from '../domain/registration.js';
import { consumeMagicLink } from '../auth/magic.js';
import { createSession } from '../auth/session.js';
import { readFile, signedFileUrl, verifyFileToken } from '../providers/storage.js';
import { handlePaymentWebhook, chargePayment } from '../domain/billing.js';
import { payments, TEST_CARDS } from '../providers/payments.js';
import { sha256, verifyPayload } from '../lib/crypto.js';
import { iconSvg } from '../ai/icons.js';
import { config } from '../config.js';
import { badRequest, notFound } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

export const publicRouter = Router();

const qrLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false });
const apiLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });

// ───── QR redirect ─────
publicRouter.get('/q/:code', qrLimiter, async (req, res) => {
  const code = String(req.params.code).toUpperCase().slice(0, 20);
  try {
    const d = await resolvePlaque(code);
    void recordScan({ ...d.ctx, type: d.scanType }, clientIp(req), req.headers['user-agent']).catch((e) => logger.error(e));
    res.setHeader('Cache-Control', 'no-store');
    if (d.kind === 'redirect') return res.redirect(302, d.url);
    const title = (await getSetting('routing.neutralTitle')) as string;
    const p =
      d.variant === 'INACTIVE'
        ? neutralPage(title, 'נותן השירות אינו זמין כרגע דרך הרשת. אפשר לפנות לבית העסק לקבלת המלצה אחרת.')
        : neutralPage('ברוכים הבאים לרשת ההמלצות', 'גלופה זו אינה פעילה כרגע. רשת ההמלצות מחברת בין בתי עסק ללקוחות שמכירים ומכבדים אותם.', d.variant === 'NOT_FOUND' ? 404 : 200);
    return res.status(p.status).type('html').send(p.html);
  } catch (e) {
    logger.error(e, 'qr resolve failed — serving fallback');
    const p = fallbackPage();
    return res.status(p.status).type('html').send(p.html);
  }
});

// ───── Join plaque ─────
publicRouter.get('/j/:code', qrLimiter, ah(async (req, res) => {
  const { token } = await startFromJoin(String(req.params.code).toUpperCase().slice(0, 30), clientIp(req), req.headers['user-agent']);
  res.setHeader('Cache-Control', 'no-store');
  res.redirect(302, `/register/${token}`);
}));

publicRouter.get('/a/:token', (req, res) => res.redirect(302, `/approve/${encodeURIComponent(req.params.token)}`));

// ───── Magic link ─────
publicRouter.get('/m/:token', ah(async (req, res) => {
  const user = await consumeMagicLink(req.params.token!);
  if (!user || user.status !== 'ACTIVE') return res.redirect(302, '/login?expired=1');
  await createSession(res, req, user.id, user.kind, true);
  res.redirect(302, user.kind === 'HOST' ? '/host' : user.kind === 'ADVERTISER' ? '/me' : '/admin');
}));

// ───── Digital card ─────
async function loadCard(slug: string) {
  return prisma.digitalCard.findUnique({
    where: { slug },
    include: { advertiser: { include: { category: { include: { icons: { where: { isCurrent: true } } } }, subscriptions: { where: { status: { notIn: ['CANCELLED', 'REJECTED'] } } } } } },
  });
}

publicRouter.get('/c/:slug', qrLimiter, ah(async (req, res) => {
  const slug = String(req.params.slug).toLowerCase();
  const card = await loadCard(slug);
  // Private previews: the owner or staff (?preview=1), or the registrant before joining (?rt=<resume token>).
  const rt = typeof req.query.rt === 'string' ? req.query.rt.slice(0, 200) : null;
  const draft = rt ? await prisma.registrationDraft.findFirst({ where: { resumeTokenHash: sha256(rt), cardSlug: slug }, include: { category: { include: { icons: { where: { isCurrent: true } } } } } }) : null;
  const preview = !!draft || (req.query.preview === '1' && !!req.user && (req.user.advertiserId === card?.advertiserId || req.user.kind === 'STAFF'));
  if (draft && (!card || card.advertiserId === draft.advertiserId) && (card || draft.cardDraft)) {
    const data = (card?.data ?? draft.cardDraft) as Record<string, any>;
    const imageUrl = data.imageKind && data.imageKind !== 'ICON' && data.imageFileId ? signedFileUrl(data.imageFileId, 3600) : null;
    res.setHeader('Cache-Control', 'no-store');
    return res.type('html').send(cardPage({ slug, template: (card?.template ?? draft.template ?? 'CLASSIC') as never, data, iconSvg: (card?.advertiser.category ?? draft.category)?.icons[0]?.svg ?? iconSvg('generic'), imageUrl, source: 'DIRECT', preview: true, category: (card?.advertiser.category ?? draft.category)?.name }));
  }
  if (!card || (!preview && card.status === 'DRAFT')) {
    const p = neutralPage('הכרטיס לא נמצא', 'ייתכן שהקישור שגוי או שהכרטיס עדיין לא פורסם.', 404);
    return res.status(404).type('html').send(p.html);
  }
  if (!preview && !(await cardVisibility(card, card.advertiser.subscriptions)).isPublic) {
    const title = (await getSetting('routing.neutralTitle')) as string;
    const p = neutralPage(title, 'כרטיס הביקור אינו זמין כרגע.');
    return res.status(200).type('html').send(p.html);
  }
  const src = req.query.src === 'plaque' ? 'PLAQUE' : req.query.src === 'direct' ? 'DIRECT' : 'SHARE';
  if (!preview) void recordVisit({ cardId: card.id, advertiserId: card.advertiserId, source: src, referrer: String(req.headers.referer ?? '').slice(0, 300) || null }, clientIp(req), req.headers['user-agent']);
  const data = card.data as Record<string, any>;
  const imageUrl = data.imageKind && data.imageKind !== 'ICON' && data.imageFileId ? `/files/${data.imageFileId}` : null;
  res.setHeader('Cache-Control', preview ? 'no-store' : 'no-cache');
  res.type('html').send(cardPage({ slug: card.slug, template: card.template, data, iconSvg: card.advertiser.category.icons[0]?.svg ?? iconSvg('generic'), imageUrl, source: src, preview: !!preview, category: card.advertiser.category.name }));
}));

publicRouter.get('/c/:slug/vcard', qrLimiter, ah(async (req, res) => {
  const card = await loadCard(String(req.params.slug).toLowerCase());
  if (!card || !(await cardVisibility(card, card.advertiser.subscriptions)).isPublic) throw notFound();
  await recordClick({ cardId: card.id, advertiserId: card.advertiserId, channel: 'VCARD', source: 'CARD' }, req.headers['user-agent']);
  res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${card.slug}.vcf"`);
  res.send(vcard(card.data as Record<string, any>, `${config.publicBaseUrl}/c/${card.slug}`));
}));

publicRouter.post('/api/c/:slug/click', apiLimiter, express.json({ type: ['application/json', 'text/plain'] }), ah(async (req, res) => {
  const b = parse(z.object({ channel: z.enum(['WHATSAPP', 'PHONE', 'WEBSITE', 'FACEBOOK', 'INSTAGRAM', 'LINKEDIN', 'EMAIL', 'VCARD', 'SHARE']), source: z.enum(['PLAQUE', 'SHARE', 'DIRECT']) }), req.body);
  const card = await prisma.digitalCard.findUnique({ where: { slug: String(req.params.slug).toLowerCase() } });
  if (card && card.status === 'ACTIVE' && b.channel !== 'VCARD') await recordClick({ cardId: card.id, advertiserId: card.advertiserId, channel: b.channel, source: b.source }, req.headers['user-agent']);
  res.status(204).end();
}));

// ───── Files ─────
publicRouter.get('/files/s/:token', ah(async (req, res) => {
  const id = verifyFileToken(req.params.token!);
  if (!id) throw notFound();
  const f = await readFile(id);
  if (!f) throw notFound();
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.type(f.file.mime).send(f.data);
}));
publicRouter.get('/files/:id', ah(async (req, res) => {
  const f = await readFile(req.params.id!);
  if (!f || !f.file.isPublic) throw notFound();
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.type(f.file.mime).send(f.data);
}));

// ───── Payment webhooks (signature verified, processed once) ─────
publicRouter.post('/webhooks/payments/:provider', express.text({ type: '*/*', limit: '256kb' }), ah(async (req, res) => {
  if (req.params.provider !== payments().name) throw notFound();
  const r = await handlePaymentWebhook(String(req.body), req.headers['x-signature'] as string | undefined);
  res.status('rejected' in r ? 400 : 200).json(r);
}));

// ───── Sandbox hosted payment page API (simulates the provider's hosted fields) ─────
publicRouter.get('/api/sandbox/session/:session', ah(async (req, res) => {
  if (!payments().isSandbox) throw notFound(); // a real provider uses its own hosted page; test cards never work there
  const s = verifyPayload<{ p: string; d?: string; r: string; mode?: string }>(req.params.session!);
  if (!s) throw badRequest('הקישור לתשלום פג תוקף');
  const p = await prisma.payment.findUnique({ where: { id: s.p } });
  if (!p) throw notFound();
  res.json({ amount: p.amount, description: p.description, status: p.status, isSandbox: payments().isSandbox, testCards: Object.entries(TEST_CARDS).map(([number, v]) => ({ number, label: v.label })), returnUrl: s.r });
}));

publicRouter.post('/api/sandbox/pay/:session', apiLimiter, express.json(), ah(async (req, res) => {
  if (!payments().isSandbox) throw notFound(); // a real provider uses its own hosted page; test cards never work there
  const s = verifyPayload<{ p: string; d?: string; r: string; mode?: string }>(req.params.session!);
  if (!s) throw badRequest('הקישור לתשלום פג תוקף');
  const b = parse(z.object({ number: z.string().max(30), expiry: z.string().max(5), cvc: z.string().max(4) }), req.body);
  const tok = await payments().tokenize(b);
  if ('error' in tok) throw badRequest(tok.error);
  const p = await prisma.payment.findUniqueOrThrow({ where: { id: s.p } });
  let result;
  if (s.mode === 'update') {
    // payment-method update link: store new token, then retry outstanding debt
    await prisma.subscription.update({ where: { id: p.subscriptionId! }, data: { paymentToken: tok.token, cardLast4: tok.last4, cardExpiry: tok.expiry } });
    result = ['FAILED', 'PENDING', 'UNKNOWN'].includes(p.status) ? await chargePayment(p.id) : p;
  } else {
    result = await payWithToken(p.id, tok);
  }
  res.json({ status: result.status, failureReason: result.failureReason, returnUrl: s.r });
}));

// ───── Payment-method update link (signed) ─────
publicRouter.get('/api/pay-update/:token', ah(async (req, res) => {
  const t = verifyPayload<{ s: string }>(req.params.token!);
  if (!t) throw badRequest('הקישור פג תוקף');
  const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: t.s }, include: { advertiser: true } });
  let debt = await prisma.payment.findFirst({ where: { subscriptionId: sub.id, status: { in: ['FAILED', 'UNKNOWN'] } }, orderBy: { createdAt: 'desc' } });
  const target = debt ?? (await prisma.payment.findFirst({ where: { subscriptionId: sub.id }, orderBy: { createdAt: 'desc' } }));
  if (!target) throw notFound();
  const { signPayload } = await import('../lib/crypto.js');
  res.json({ name: sub.advertiser.fullName, debt: debt ? { amount: debt.amount, reason: debt.failureReason } : null, card: sub.cardLast4, session: signPayload({ p: target.id, r: '/pay/done', mode: 'update' }, 30 * 60) });
}));

export { findDraft };
