import fs from 'node:fs';

// Local development convenience: load .env if present (never committed; production uses real env vars).
if (process.env.NODE_ENV !== 'production' && fs.existsSync('.env')) process.loadEnvFile('.env');

function env(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined) throw new Error(`Missing required env var ${name}`);
  return v;
}

const nodeEnv = process.env.NODE_ENV ?? 'development';
const isProd = nodeEnv === 'production';

function secret(name: string, devFallback: string): string {
  const v = process.env[name];
  if (v) return v;
  if (isProd) throw new Error(`Missing required secret ${name} in production`);
  return devFallback;
}

export const config = {
  nodeEnv,
  isProd,
  isTest: nodeEnv === 'test',
  port: Number(process.env.PORT ?? 4000),
  publicBaseUrl: env('PUBLIC_BASE_URL', 'http://localhost:4000'),
  brandName: env('BRAND_NAME', 'Trust Match'),
  databaseUrl: env('DATABASE_URL'),
  sessionSecret: secret('SESSION_SECRET', 'dev-session-secret-change-me-0123456789'),
  // 32-byte key, base64. Used for field-level encryption (bank details, TOTP secrets).
  fieldEncryptionKey: secret('FIELD_ENCRYPTION_KEY', 'ZGV2LWZpZWxkLWtleS0zMi1ieXRlcy1sb25nLSEhISE='),
  ipHashSalt: secret('IP_HASH_SALT', 'dev-ip-salt'),
  storageDir: env('STORAGE_DIR', './storage'),
  webDistDir: env('WEB_DIST_DIR', '../web/dist'),
  // Providers. Only sandbox adapters ship; real ones need an explicit business decision (OPEN_DECISIONS #14–#17).
  paymentProvider: env('PAYMENT_PROVIDER', 'sandbox'),
  paymentWebhookSecret: secret('PAYMENT_WEBHOOK_SECRET', 'dev-webhook-secret'),
  documentsProvider: env('DOCUMENTS_PROVIDER', 'sandbox'),
  messagingProvider: env('MESSAGING_PROVIDER', 'sandbox'),
  aiProvider: env('AI_PROVIDER', 'local'),
  // Public sandbox inbox page showing simulated WhatsApp/SMS messages (preview/demo only; never with a real provider).
  sandboxInbox: (process.env.SANDBOX_INBOX ?? (isProd ? 'false' : 'true')) === 'true',
  // Preview/demo helpers (show demo staff 2FA code). Refused in production.
  demoMode: !isProd && process.env.DEMO_MODE === 'true',
  runJobs: (process.env.RUN_JOBS ?? 'true') === 'true',
  cookieSecure: (process.env.COOKIE_SECURE ?? (isProd ? 'true' : 'false')) === 'true',
};
