// Auth: phone + OTP for advertisers/hosts (no permanent password), email+password+TOTP 2FA for staff.
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { ah, parse } from '../lib/http.js';
import { normalizePhone } from '../lib/phone.js';
import { issueOtp, verifyOtp, captchaRequired } from '../auth/otp.js';
import { createSession, destroySession } from '../auth/session.js';
import { badRequest, blocked, unauthorized } from '../lib/errors.js';
import { decryptField, encryptField, signPayload, verifyPayload, randomDigits } from '../lib/crypto.js';
import { generateSecret, otpauthUrl, totpAt, verifyTotp } from '../lib/totp.js';
import { audit } from '../lib/audit.js';
import { config } from '../config.js';
import QRCode from 'qrcode';

export const authRouter = Router();
// Brute-force protection applies to credential-bearing requests (OTP, password, 2FA). Session reads (GET /me) are
// made on every page load and are protected by the session itself.
const limiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, skip: (req) => req.method === 'GET' && req.path === '/me' });
authRouter.use(limiter);

/** Simple built-in challenge used as CAPTCHA after repeated failures (adapter for a real CAPTCHA provider). */
function newChallenge() {
  const a = Number(randomDigits(1)) + 2;
  const b = Number(randomDigits(1)) + 1;
  return { question: `כמה זה ${a} + ${b}?`, token: signPayload({ ans: a + b }, 600) };
}
function checkChallenge(token?: string, answer?: string) {
  const p = token ? verifyPayload<{ ans: number }>(token) : null;
  return !!p && Number(answer) === p.ans;
}

const GENERIC_SENT = { sent: true, message: 'אם המספר רשום במערכת, נשלח אליו קוד חד-פעמי' };

authRouter.post('/otp/request', ah(async (req, res) => {
  const b = parse(z.object({ phone: z.string().max(20), captchaToken: z.string().optional(), captchaAnswer: z.string().optional() }), req.body);
  const phone = normalizePhone(b.phone);
  if (!phone) throw badRequest('מספר טלפון לא תקין');
  if (await captchaRequired(phone)) {
    if (!checkChallenge(b.captchaToken, b.captchaAnswer)) return res.status(428).json({ captcha: newChallenge(), error: { message: 'נדרש אימות נוסף' } });
  }
  const user = await prisma.user.findUnique({ where: { phone } });
  const cfg = { resendSeconds: 45 };
  // Never reveal whether the account exists: same response either way.
  if (user && user.status === 'ACTIVE' && user.kind !== 'STAFF') {
    // A resend-too-soon error would only happen for real accounts, so it is answered like any other request
    // (the screen already shows the resend countdown); otherwise the status code would reveal that the number exists.
    try {
      const r = await issueOtp(phone, 'LOGIN', { send: true });
      cfg.resendSeconds = r.resendSeconds;
    } catch (e) {
      if (!(e instanceof Error && 'status' in e && (e as { status: number }).status === 429)) throw e;
    }
  }
  res.json({ ...GENERIC_SENT, resendSeconds: cfg.resendSeconds });
}));

authRouter.post('/otp/verify', ah(async (req, res) => {
  const b = parse(z.object({ phone: z.string().max(20), code: z.string().regex(/^\d{4,8}$/) }), req.body);
  const phone = normalizePhone(b.phone);
  if (!phone) throw badRequest('מספר טלפון לא תקין');
  const r = await verifyOtp(phone, 'LOGIN', b.code);
  const user = r.ok ? await prisma.user.findUnique({ where: { phone } }) : null;
  if (!r.ok || !user || user.status !== 'ACTIVE' || user.kind === 'STAFF') throw unauthorized('הקוד שגוי או שפג תוקפו');
  const csrf = await createSession(res, req, user.id, user.kind, true);
  await audit(prisma, { type: user.kind as never, id: user.id, label: user.name }, 'User', user.id, 'auth.login_otp');
  res.json({ ok: true, kind: user.kind, csrf });
}));

// ───── Staff ─────
authRouter.post('/staff/login', ah(async (req, res) => {
  const b = parse(z.object({ email: z.string().email().max(120), password: z.string().min(1).max(200), captchaToken: z.string().optional(), captchaAnswer: z.string().optional() }), req.body);
  const key = `staff:${b.email.toLowerCase()}`;
  const t = await prisma.loginThrottle.findUnique({ where: { key } });
  if (t?.lockedUntil && t.lockedUntil > new Date()) throw blocked('החשבון נעול זמנית');
  if (t?.captchaRequired && !checkChallenge(b.captchaToken, b.captchaAnswer)) return res.status(428).json({ captcha: newChallenge(), error: { message: 'נדרש אימות נוסף' } });
  const user = await prisma.user.findUnique({ where: { email: b.email.toLowerCase() }, include: { role: true } });
  const ok = !!user && user.kind === 'STAFF' && user.status === 'ACTIVE' && !!user.passwordHash && (await bcrypt.compare(b.password, user.passwordHash));
  if (!ok) {
    const f = await prisma.loginThrottle.upsert({ where: { key }, create: { key, failures: 1 }, update: { failures: { increment: 1 } } });
    if (f.failures >= 3) await prisma.loginThrottle.update({ where: { key }, data: { captchaRequired: true } });
    if (f.failures >= 6) await prisma.loginThrottle.update({ where: { key }, data: { lockedUntil: new Date(Date.now() + 15 * 60_000), failures: 0 } });
    throw unauthorized('פרטי התחברות שגויים');
  }
  await prisma.loginThrottle.deleteMany({ where: { key } });
  const needs2fa = user!.role?.requires2fa ?? true;
  const csrf = await createSession(res, req, user!.id, 'STAFF', !needs2fa);
  res.json({ ok: true, csrf, mfa: needs2fa ? (user!.totpEnabled ? 'VERIFY' : 'SETUP') : 'NONE' });
}));

authRouter.post('/staff/2fa/setup', ah(async (req, res) => {
  if (!req.user || req.user.kind !== 'STAFF') throw unauthorized();
  const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user.id } });
  if (u.totpEnabled && !req.user.mfaPassed) throw unauthorized('2FA כבר הוגדר');
  const secret = generateSecret();
  await prisma.user.update({ where: { id: u.id }, data: { totpSecretEnc: encryptField(secret), totpEnabled: false } });
  const url = otpauthUrl(secret, u.email ?? u.name, config.brandName);
  res.json({ secret, otpauthUrl: url, qrSvg: await QRCode.toString(url, { type: 'svg', margin: 1 }) });
}));

authRouter.post('/staff/2fa/verify', ah(async (req, res) => {
  if (!req.user || req.user.kind !== 'STAFF') throw unauthorized();
  const b = parse(z.object({ code: z.string().regex(/^\d{6}$/) }), req.body);
  const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user.id } });
  const secret = decryptField(u.totpSecretEnc);
  if (!secret || !verifyTotp(secret, b.code)) throw unauthorized('קוד אימות שגוי');
  await prisma.user.update({ where: { id: u.id }, data: { totpEnabled: true } });
  await prisma.session.update({ where: { id: req.user.sessionId }, data: { mfaPassed: true } });
  await audit(prisma, { type: 'STAFF', id: u.id, label: u.name }, 'User', u.id, 'auth.login_staff_2fa');
  res.json({ ok: true });
}));

/** Preview only: shows the current 2FA code for fictional demo staff accounts so reviewers can sign in. */
authRouter.get('/staff/2fa/demo-code', ah(async (req, res) => {
  if (!config.demoMode || !req.user || req.user.kind !== 'STAFF') throw unauthorized();
  const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user.id } });
  if (!u.email?.endsWith('@demo.trustmatch.test')) throw unauthorized();
  const secret = decryptField(u.totpSecretEnc);
  res.json({ code: secret ? totpAt(secret, Date.now()) : null, demo: true });
}));

authRouter.post('/logout', ah(async (req, res) => {
  await destroySession(req, res);
  res.json({ ok: true });
}));

authRouter.get('/me', ah(async (req, res) => {
  if (!req.user) return res.json({ user: null });
  const u = req.user;
  res.json({
    user: { id: u.id, kind: u.kind, name: u.name, role: u.roleKey, permissions: [...u.permissions], mfaPassed: u.mfaPassed, requires2fa: u.requires2fa, totpEnabled: u.totpEnabled },
    csrf: req.csrfToken,
  });
}));
