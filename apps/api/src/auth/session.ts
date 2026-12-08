import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { forbidden, unauthorized } from '../lib/errors.js';
import { clientIp } from '../lib/http.js';
import type { PermissionKey } from './permissions.js';

export interface SessionUser {
  id: string;
  kind: 'STAFF' | 'ADVERTISER' | 'HOST';
  name: string;
  roleKey?: string | null;
  permissions: Set<string>;
  advertiserId?: string | null;
  hostId?: string | null;
  sessionId: string;
  mfaPassed: boolean;
  requires2fa: boolean;
  totpEnabled: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
      csrfToken?: string;
    }
  }
}

export const COOKIE = 'tm_sid';
const TTL_MS: Record<string, number> = { STAFF: 12 * 3600_000, ADVERTISER: 30 * 24 * 3600_000, HOST: 30 * 24 * 3600_000 };

export async function createSession(res: Response, req: Request, userId: string, kind: string, mfaPassed: boolean) {
  const token = randomToken(32);
  const csrf = randomToken(16);
  await prisma.session.create({
    data: {
      id: sha256(token),
      userId,
      mfaPassed,
      csrfToken: csrf,
      ip: clientIp(req),
      userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300),
      expiresAt: new Date(Date.now() + (TTL_MS[kind] ?? 3600_000)),
    },
  });
  await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: TTL_MS[kind],
  });
  return csrf;
}

export async function destroySession(req: Request, res: Response) {
  const token = req.cookies?.[COOKIE];
  if (token) await prisma.session.updateMany({ where: { id: sha256(token) }, data: { revokedAt: new Date() } });
  res.clearCookie(COOKIE, { path: '/' });
}

/** Loads the session user (if any). Never trusts client-supplied ids. */
export async function loadSession(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.[COOKIE];
    if (token) {
      const s = await prisma.session.findUnique({
        where: { id: sha256(token) },
        include: { user: { include: { role: { include: { permissions: true } } } } },
      });
      if (s && !s.revokedAt && s.expiresAt > new Date() && s.user.status === 'ACTIVE') {
        const u = s.user;
        req.user = {
          id: u.id,
          kind: u.kind,
          name: u.name,
          roleKey: u.role?.key ?? null,
          permissions: new Set(u.role?.permissions.map((p) => p.permissionKey) ?? []),
          advertiserId: u.advertiserId,
          hostId: u.hostId,
          sessionId: s.id,
          mfaPassed: s.mfaPassed,
          requires2fa: u.kind === 'STAFF' && (u.role?.requires2fa ?? true),
          totpEnabled: u.totpEnabled,
        };
        req.csrfToken = s.csrfToken;
      }
    }
    next();
  } catch (e) {
    next(e);
  }
}

/** CSRF: mutating requests from an authenticated session must echo the session's CSRF token in a header. */
export function csrfGuard(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !req.user) return next();
  const h = req.headers['x-csrf-token'];
  if (!h || h !== req.csrfToken) return next(forbidden('בקשה לא תקינה (CSRF)'));
  next();
}

export function requireKind(kind: SessionUser['kind']) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (req.user.kind !== kind) return next(forbidden());
    if (kind === 'STAFF' && req.user.requires2fa && !req.user.mfaPassed) return next(unauthorized('נדרש אימות דו-שלבי'));
    next();
  };
}

export function requirePerm(...perms: PermissionKey[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || req.user.kind !== 'STAFF') return next(unauthorized());
    if (req.user.requires2fa && !req.user.mfaPassed) return next(unauthorized('נדרש אימות דו-שלבי'));
    if (!perms.some((p) => req.user!.permissions.has(p))) return next(forbidden());
    next();
  };
}

export const can = (req: Request, p: PermissionKey) => !!req.user?.permissions.has(p);
