// Express app assembly: security middleware, session, CSRF, routers, SPA hosting and a uniform error envelope.
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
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
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'img-src': ["'self'", 'data:', 'blob:'],
          'script-src': ["'self'", "'unsafe-inline'"], // card page beacon is inline; no third-party scripts
          'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
          'connect-src': ["'self'"],
          'frame-ancestors': ["'none'"],
          'upgrade-insecure-requests': config.cookieSecure ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(cookieParser());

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
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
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
