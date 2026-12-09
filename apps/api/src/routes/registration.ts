// Registration wizard API (token-scoped drafts) + host approval link API.
import { Router } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { ah, clientIp, parse } from '../lib/http.js';
import * as reg from '../domain/registration.js';
import { publicCatalog } from '../domain/catalog.js';
import { issueOtp, verifyOtp } from '../auth/otp.js';
import { badRequest, unauthorized } from '../lib/errors.js';
import { saveFile } from '../providers/storage.js';
import { cardDataSchema } from '../domain/cards.js';

export const regRouter = Router();
const limiter = rateLimit({ windowMs: 60_000, limit: 90, standardHeaders: true, legacyHeaders: false });
regRouter.use(limiter);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
const ALLOWED = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

const cropSchema = z.object({ x: z.number().finite().min(0), y: z.number().finite().min(0), w: z.number().finite().positive(), h: z.number().finite().positive() });
/** Parses the optional crop form field; malformed input is a 400, never a 500. */
export function parseCrop(raw: unknown) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  try { return cropSchema.parse(typeof raw === 'string' ? JSON.parse(raw) : raw); } catch { throw badRequest('נתוני חיתוך לא תקינים'); }
}

/** Validate type & size, crop, compress, strip metadata → WebP. SVG is rasterised (never served as SVG).
 *  The declared MIME type is not trusted: the decoded format must match, and decoding is capped against pixel bombs. */
export async function processImage(buf: Buffer, mime: string, crop?: { x: number; y: number; w: number; h: number }) {
  if (!ALLOWED.includes(mime)) throw badRequest('סוג קובץ לא נתמך. ניתן להעלות PNG, JPG, WEBP או SVG');
  try {
    let img = sharp(buf, { density: mime === 'image/svg+xml' ? 300 : undefined, limitInputPixels: 40_000_000 }).rotate();
    const meta = await img.metadata();
    if (!meta.width || !meta.height || !['png', 'jpeg', 'webp', 'svg'].includes(meta.format ?? '')) throw badRequest('קובץ תמונה לא תקין');
    if (crop) {
      const left = Math.min(Math.round(crop.x), meta.width - 1);
      const top = Math.min(Math.round(crop.y), meta.height - 1);
      const width = Math.max(1, Math.min(Math.round(crop.w), meta.width - left));
      const height = Math.max(1, Math.min(Math.round(crop.h), meta.height - top));
      img = img.extract({ left, top, width, height });
    }
    return await img.resize(512, 512, { fit: 'cover' }).webp({ quality: 82 }).toBuffer();
  } catch (e) {
    if (e instanceof Error && 'status' in e) throw e;
    throw badRequest('לא ניתן לעבד את קובץ התמונה');
  }
}

regRouter.get('/catalog', ah(async (_req, res) => res.json(await publicCatalog())));
// Public plan comparison for the landing page: exactly what the signup's plan screen shows (signup-visible, active plans).
regRouter.get('/plans', ah(async (_req, res) => res.json(await reg.signupPlans())));

regRouter.post('/start', ah(async (_req, res) => {
  // direct registration without a join code (generic page): no host association
  const { token } = await reg.createDraft(null);
  res.json({ token });
}));

regRouter.get('/:token', ah(async (req, res) => res.json(await reg.draftView(req.params.token!))));

regRouter.post('/:token/category', ah(async (req, res) => {
  const b = parse(z.object({ categoryId: z.string() }), req.body);
  res.json(await reg.setCategory(req.params.token!, b.categoryId));
}));

regRouter.post('/:token/other', ah(async (req, res) => {
  const b = parse(z.object({ text: z.string().trim().min(2, 'נא להזין 2–80 תווים').max(80, 'נא להזין 2–80 תווים') }), req.body);
  res.json(await reg.submitOtherText(req.params.token!, b.text));
}));

regRouter.post('/:token/similar', ah(async (req, res) => {
  const b = parse(z.object({ categoryId: z.string().optional(), createNew: z.string().max(80).optional() }), req.body);
  res.json(await reg.resolveSimilar(req.params.token!, b));
}));

regRouter.post('/:token/details', ah(async (req, res) => {
  const b = parse(
    z.object({
      fullName: z.string().max(80),
      businessName: z.string().max(100),
      phone: z.string().max(20),
      whatsapp: z.string().max(20).optional(),
      sameWhatsapp: z.boolean().optional(),
      email: z.string().max(120).optional(),
      contactConsent: z.boolean().optional(),
    }),
    req.body,
  );
  res.json(await reg.setDetails(req.params.token!, b));
}));

regRouter.post('/:token/otp/send', ah(async (req, res) => {
  const d = await reg.findDraft(req.params.token!);
  if (!d.phone) throw badRequest('חסר מספר טלפון');
  const r = await issueOtp(d.phone, 'REGISTRATION', { send: true, meta: { draftId: d.id } });
  res.json({ sent: true, resendSeconds: r.resendSeconds });
}));

regRouter.post('/:token/otp/verify', ah(async (req, res) => {
  const b = parse(z.object({ code: z.string().regex(/^\d{4,8}$/) }), req.body);
  const d = await reg.findDraft(req.params.token!);
  const r = await verifyOtp(d.phone!, 'REGISTRATION', b.code);
  if (!r.ok || r.meta?.draftId !== d.id) throw unauthorized('הקוד שגוי או שפג תוקפו');
  await reg.markPhoneVerified(req.params.token!);
  res.json(await reg.draftView(req.params.token!));
}));

regRouter.post('/:token/plan', ah(async (req, res) => {
  const b = parse(z.object({ planId: z.string() }), req.body);
  res.json(await reg.setPlan(req.params.token!, b.planId));
}));

regRouter.get('/:token/questions', ah(async (req, res) => res.json(await reg.cardQuestions(req.params.token!))));

regRouter.post('/:token/answers', ah(async (req, res) => {
  const b = parse(
    z.object({
      services: z.array(z.string().max(60)).max(20).optional(),
      audience: z.array(z.string().max(60)).max(10).optional(),
      segment: z.string().max(20).optional(),
      contact: z.array(z.string().max(30)).max(5).optional(),
      unique: z.array(z.string().max(80)).max(10).optional(),
      links: z.record(z.string(), z.string().max(300)).optional(),
    }),
    req.body,
  );
  res.json(await reg.saveAnswers(req.params.token!, b));
}));

regRouter.post('/:token/image', upload.single('file'), ah(async (req, res) => {
  const d = await reg.findDraft(req.params.token!);
  const kind = z.enum(['LOGO', 'PHOTO']).parse(req.body.kind);
  if (!req.file) throw badRequest('לא נבחר קובץ');
  const crop = parseCrop(req.body.crop);
  const out = await processImage(req.file.buffer, req.file.mimetype, crop);
  const f = await saveFile(out, { kind: kind === 'LOGO' ? 'LOGO' : 'CARD_IMAGE', mime: 'image/webp', ext: 'webp', isPublic: false, ownerType: 'DRAFT', ownerId: d.id });
  await reg.setImage(req.params.token!, kind, f.id);
  const { signedFileUrl } = await import('../providers/storage.js');
  res.json({ fileId: f.id, url: signedFileUrl(f.id) });
}));

regRouter.post('/:token/image/default', ah(async (req, res) => res.json(await reg.setImage(req.params.token!, 'ICON', null))));

regRouter.post('/:token/card/generate', ah(async (req, res) => res.json(await reg.generateCardDraft(req.params.token!))));

regRouter.post('/:token/card/approve', ah(async (req, res) => {
  const b = parse(z.object({ card: cardDataSchema, template: z.enum(['CLASSIC', 'BOLD', 'WARM']) }), req.body);
  res.json(await reg.approveCard(req.params.token!, b.card, b.template));
}));

regRouter.post('/:token/step', ah(async (req, res) => {
  // record navigation for drop-off measurement (spec p.18 proposal)
  const b = parse(z.object({ step: z.string().max(40) }), req.body);
  const d = await reg.findDraft(req.params.token!);
  const { prisma } = await import('../db.js');
  const log = ((d.stepLog as unknown[]) ?? []).concat({ step: b.step, at: new Date().toISOString() }).slice(-100);
  await prisma.registrationDraft.update({ where: { id: d.id }, data: { step: d.status === 'IN_PROGRESS' ? b.step : d.step, lastActivityAt: new Date(), stepLog: log as never } });
  res.status(204).end();
}));

regRouter.post('/:token/submit', ah(async (req, res) => res.json(await reg.submitRegistration(req.params.token!))));
regRouter.post('/:token/resend-approval', ah(async (req, res) => res.json(await reg.resendApproval(req.params.token!))));

regRouter.post('/:token/pay', ah(async (req, res) => {
  const b = parse(z.object({ agreementVersion: z.string(), consent: z.boolean() }), req.body);
  res.json(await reg.startPayment(req.params.token!, b, clientIp(req), req.headers['user-agent']));
}));

// ───── Host approval link ─────
export const approvalRouter = Router();
approvalRouter.use(rateLimit({ windowMs: 60_000, limit: 30 }));
approvalRouter.get('/:token', ah(async (req, res) => res.json(await reg.approvalView(req.params.token!))));
approvalRouter.post('/:token', ah(async (req, res) => {
  const b = parse(z.object({ decision: z.enum(['APPROVE', 'REJECT']), reason: z.string().max(500).optional() }), req.body);
  res.json(await reg.decideApproval(req.params.token!, b.decision, b.reason, clientIp(req), req.headers['user-agent']));
}));
