// Phone OTP: 6 digits, hashed, short TTL, single use, attempt limit, temporary lock, captcha flag (spec p.38, p.82).
import { prisma } from '../db.js';
import { hmac, randomDigits, safeEqual } from '../lib/crypto.js';
import { blocked, tooMany } from '../lib/errors.js';
import { getSetting } from '../lib/settings.js';
import { notify } from '../domain/notifications.js';
import type { OtpPurpose } from '@prisma/client';

const hashCode = (phone: string, code: string) => hmac(`${phone}:${code}`);

async function throttle(key: string) {
  const t = await prisma.loginThrottle.findUnique({ where: { key } });
  if (t?.lockedUntil && t.lockedUntil > new Date()) throw blocked('החשבון נעול זמנית עקב ניסיונות רבים. נסו שוב מאוחר יותר');
  return t;
}

async function registerFailure(key: string) {
  const cfg = await getSetting('otp');
  const t = await prisma.loginThrottle.upsert({
    where: { key },
    create: { key, failures: 1 },
    update: { failures: { increment: 1 } },
  });
  const data: { lockedUntil?: Date; captchaRequired?: boolean; failures?: number } = {};
  if (t.failures >= cfg.captchaAfterFailures) data.captchaRequired = true;
  if (t.failures >= cfg.maxAttempts) {
    data.lockedUntil = new Date(Date.now() + cfg.lockMinutes * 60_000);
    data.failures = 0;
  }
  if (Object.keys(data).length) await prisma.loginThrottle.update({ where: { key }, data });
}

export async function issueOtp(phone: string, purpose: OtpPurpose, opts: { send: boolean; meta?: Record<string, unknown> }) {
  const cfg = await getSetting('otp');
  await throttle(`otp:${phone}`);
  const last = await prisma.otpCode.findFirst({ where: { phone, purpose }, orderBy: { createdAt: 'desc' } });
  if (last && Date.now() - last.createdAt.getTime() < cfg.resendSeconds * 1000) {
    throw tooMany(`ניתן לשלוח קוד חדש בעוד ${Math.ceil((cfg.resendSeconds * 1000 - (Date.now() - last.createdAt.getTime())) / 1000)} שניות`);
  }
  const hourCount = await prisma.otpCode.count({ where: { phone, createdAt: { gt: new Date(Date.now() - 3600_000) } } });
  if (hourCount >= 8) throw tooMany();
  const code = randomDigits(cfg.length);
  await prisma.otpCode.updateMany({ where: { phone, purpose, consumedAt: null }, data: { consumedAt: new Date() } });
  await prisma.otpCode.create({
    data: { phone, purpose, codeHash: hashCode(phone, code), expiresAt: new Date(Date.now() + cfg.ttlSeconds * 1000), meta: opts.meta as never },
  });
  if (opts.send) {
    await notify('otp_code', { type: 'PHONE', phone }, { code, minutes: Math.round(cfg.ttlSeconds / 60) }, { immediate: true });
  }
  return { code, resendSeconds: cfg.resendSeconds, ttlSeconds: cfg.ttlSeconds };
}

/** Returns true if valid. Generic failure; never reveals whether an account exists. */
export async function verifyOtp(phone: string, purpose: OtpPurpose, code: string): Promise<{ ok: boolean; meta?: any }> {
  const cfg = await getSetting('otp');
  await throttle(`otp:${phone}`);
  const otp = await prisma.otpCode.findFirst({
    where: { phone, purpose, consumedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  });
  if (!otp || otp.attempts >= cfg.maxAttempts) {
    await registerFailure(`otp:${phone}`);
    return { ok: false };
  }
  const ok = safeEqual(otp.codeHash, hashCode(phone, code.trim()));
  if (!ok) {
    await prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
    await registerFailure(`otp:${phone}`);
    return { ok: false };
  }
  await prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
  await prisma.loginThrottle.deleteMany({ where: { key: `otp:${phone}` } });
  return { ok: true, meta: otp.meta };
}

export async function captchaRequired(phone: string) {
  const t = await prisma.loginThrottle.findUnique({ where: { key: `otp:${phone}` } });
  return !!t?.captchaRequired;
}
