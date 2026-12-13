// Express app assembly: security middleware, session, CSRF, routers, SPA hosting and a uniform error envelope.
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import fs from 'node:fs';
import { ZodError } from 'zod';
import { providerStatus } from './providers/registry.js';
import { config } from './config.js';
import { prisma } from './db.js';
import { logger } from './lib/logger.js';
import { AppError } from './lib/errors.js';
import { loadSession, csrfGuard, requireKind } from './auth/session.js';
import { publicRouter } from './routes/public.js';
import { routeCacheStats } from './domain/routing.js';
import './domain/privacy.js'; // registers the PRIVACY_ERASE approval executor
import { authRouter } from './routes/auth.js';
import { regRouter, approvalRouter } from './routes/registration.js';
import { meRouter, hostRouter } from './routes/portal.js';
import { adminCore } from './routes/admin/core.js';
import { adminPeople } from './routes/admin/people.js';
import { adminOps, installerRouter } from './routes/admin/ops.js';
import { adminMoney } from './routes/admin/money.js';
import { ah } from './lib/http.js';
import { normalizePhone } from './lib/phone.js';
// side-effect imports: register approval executors and job handlers
import './domain/billing.js';
import './domain/catalog.js';
import './domain/hosts.js';
import './domain/installations.js';
import './domain/payouts.js';
import './domain/plaques.js';
import './domain/registration.js';
import './domain/notifications.js';
import './jobs/automations.js';

export function createApp() {
  const app = express();
  // Number of reverse-proxy hops in front of the app (client IP for rate limits/scan hashing). Set TRUST_PROXY=0
  // when the app is exposed directly, otherwise clients could spoof X-Forwarded-For to dodge rate limits.
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  // Per-response nonce: the only inline scripts (card page beacon, print sheet) carry it; no 'unsafe-inline' for scripts.
  app.use((_req, res, next) => { res.locals.cspNonce = crypto.randomBytes(16).toString('base64'); next(); });
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'img-src': ["'self'", 'data:', 'blob:'],
          'script-src': ["'self'", (_req, res) => `'nonce-${(res as Response).locals.cspNonce}'`],
          'script-src-attr': ["'none'"],
          'style-src': ["'self'", "'unsafe-inline'"], // inline style attributes (card themes); fonts are self-hosted
          'font-src': ["'self'", 'data:'],
          'object-src': ["'none'"],
          'base-uri': ["'self'"],
          'form-action': ["'self'"],
          'connect-src': ["'self'"],
          'frame-ancestors': ["'none'"],
          'upgrade-insecure-requests': config.cookieSecure ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(cookieParser());

  // Optional staging gate: the whole site (except the health check) asks for DEMO_PASSWORD. Not a user login.
  if (config.demoPassword) {
    const want = crypto.createHash('sha256').update(config.demoPassword).digest();
    // Wrong passwords are limited per client address (GATE_MAX_FAILURES per 15 minutes), so the gate cannot be guessed.
    const failures = new Map<string, { n: number; until: number }>();
    const WINDOW = 15 * 60_000;
    app.use((req, res, next) => {
      if (req.path === '/healthz') return next();
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      const key = req.ip ?? 'unknown';
      const now = Date.now();
      const f = failures.get(key);
      if (f && f.until < now) failures.delete(key);
      const m = /^Basic (.+)$/.exec(req.headers.authorization ?? '');
      const pass = m ? Buffer.from(m[1]!, 'base64').toString('utf8').split(':').slice(1).join(':') : '';
      if ((failures.get(key)?.n ?? 0) >= config.gateMaxFailures) {
        res.setHeader('Retry-After', String(Math.ceil(((failures.get(key)?.until ?? now) - now) / 1000)));
        return res.status(429).type('text').send('Trust Match staging – too many attempts, try again later');
      }
      if (crypto.timingSafeEqual(crypto.createHash('sha256').update(pass).digest(), want)) return next();
      if (m) {
        const cur = failures.get(key) ?? { n: 0, until: now + WINDOW };
        cur.n += 1;
        failures.set(key, cur);
        if (failures.size > 10_000) failures.clear(); // bounded memory under a flood of addresses
      }
      res.setHeader('WWW-Authenticate', 'Basic realm="Trust Match staging", charset="UTF-8"');
      res.status(401).type('text').send('Trust Match staging – password required');
    });
  }

  app.get('/healthz', ah(async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true, env: config.nodeEnv, sandbox: providerStatus().some((p) => p.mode === 'SANDBOX'), qrCache: routeCacheStats(), providers: Object.fromEntries(providerStatus().map((p) => [p.kind, p.mode === 'SANDBOX' && p.adapter !== 'sandbox' ? `${p.adapter} (sandbox)` : p.adapter])) });
  }));

  // Public surface (QR, cards, files, webhooks need raw bodies) is mounted before the JSON parser.
  app.use(publicRouter);
  app.use(express.json({ limit: '1mb' }));
  app.use(loadSession);
  app.use('/api', csrfGuard);

  app.use('/api/auth', authRouter);
  app.use('/api/register', regRouter);
  app.use('/api/approve', approvalRouter);
  // Throttle the authenticated APIs per session (falls back to client IP), on top of the stricter auth/public limiters.
  const sessionLimiter = rateLimit({
    windowMs: 60_000, limit: config.apiRateLimit, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req) => (req.user?.sessionId ? `s:${req.user.sessionId}` : `ip:${req.ip}`),
    validate: { keyGeneratorIpFallback: false },
    handler: (_req, res) => res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'יותר מדי בקשות – נסו שוב בעוד דקה' } }),
  });
  app.use(['/api/me', '/api/host', '/api/admin', '/api/installer'], sessionLimiter);
  app.use('/api/me', requireKind('ADVERTISER'), meRouter);
  app.use('/api/host', requireKind('HOST'), hostRouter);
  app.use('/api/admin', requireKind('STAFF'), adminCore, adminPeople, adminOps, adminMoney);
  app.use('/api/installer', requireKind('STAFF'), installerRouter);

  // Sandbox inbox: shows simulated WhatsApp/SMS/email so the preview can be used end-to-end without real messages.
  app.get('/api/sandbox/inbox', ah(async (req, res) => {
    if (!config.sandboxInbox) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'לא זמין' } });
    const phone = req.query.phone ? normalizePhone(String(req.query.phone)) : null;
    const rows = await prisma.notification.findMany({
      where: { isSandbox: true, ...(phone ? { toAddress: phone } : {}) },
      orderBy: { createdAt: 'desc' }, take: 100,
      select: { id: true, channel: true, toAddress: true, body: true, status: true, templateKey: true, createdAt: true, error: true },
    });
    res.json({ sandbox: true, rows });
  }));

  app.use('/api', (_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'נתיב לא קיים' } }));

  // SPA (apps/web build). Any non-API GET falls back to index.html.
  const dist = path.resolve(config.webDistDir);
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    // Hashed build files never change: cached for a year. A file that no longer exists (an old tab asking for a chunk of
    // the previous version after an update) gets a real 404 – never index.html served as JavaScript, which used to
    // end in a white screen; the app then reloads itself once onto the new version (see web/src/main.tsx).
    app.use('/assets', express.static(path.join(dist, 'assets'), { index: false, immutable: true, maxAge: '1y' }));
    app.use('/assets', (_req, res) => res.status(404).type('text/plain').set('Cache-Control', 'no-store').send('Not found'));
    app.use(express.static(dist, { index: false, maxAge: '1h', setHeaders: (res, f) => { if (f.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache'); } }));
    // The page itself is always revalidated, so a new version is picked up on the next load.
    app.get('*', (_req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(dist, 'index.html')));
  }

  // Error envelope { error: { code, message, details } }
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    if (err instanceof ZodError) return res.status(400).json({ error: { code: 'VALIDATION', message: 'נתונים לא תקינים', details: err.flatten() } });
    const e = err as { code?: string; type?: string; status?: number };
    if (e?.code === 'P2025') return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'הרשומה לא נמצאה' } });
    if (e?.code === 'P2002') return res.status(409).json({ error: { code: 'CONFLICT', message: 'הרשומה כבר קיימת' } });
    if (e?.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'BAD_JSON', message: 'גוף בקשה לא תקין' } });
    if (e?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: { code: 'TOO_LARGE', message: 'הקובץ גדול מדי' } });
    logger.error({ err, path: req.path }, 'unhandled error');
    res.status(500).json({ error: { code: 'INTERNAL', message: 'אירעה שגיאה. נסו שוב בעוד רגע.' } });
  });
  return app;
}
