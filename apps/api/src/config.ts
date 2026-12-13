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

// Database isolation: each kind of run has its own database, recognised by its name suffix
// (_test = unit/API tests, _e2e = browser tests, _load = load tests). A run may never use another kind's database.
const dbName = (() => { try { return decodeURIComponent(new URL(env('DATABASE_URL')).pathname.slice(1)); } catch { return ''; } })();
const dbKind = /_test$/.test(dbName) ? 'test' : /_e2e$/.test(dbName) ? 'e2e' : /_load$/.test(dbName) ? 'load' : 'app';
if (nodeEnv === 'test' && dbKind !== 'test') throw new Error(`NODE_ENV=test requires a dedicated *_test database (got "${dbName}")`);
if (isProd && dbKind !== 'app') throw new Error(`Refusing to run in production against a ${dbKind} database ("${dbName}")`);

export const config = {
  dbName,
  dbKind,
  nodeEnv,
  isProd,
  isTest: nodeEnv === 'test',
  port: Number(process.env.PORT ?? 4000),
  // Without an explicit address, links and QR codes point at the port this server listens on (QA 10).
  publicBaseUrl: env('PUBLIC_BASE_URL', `http://localhost:${Number(process.env.PORT ?? 4000)}`).replace(/\/+$/, ''),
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
  // Public view of simulated messages (includes OTP codes): preview only, refused in production whatever the env says.
  sandboxInbox: !isProd && (process.env.SANDBOX_INBOX ?? 'true') === 'true',
  // Preview/demo helpers (show demo staff 2FA code). Refused in production.
  demoMode: !isProd && process.env.DEMO_MODE === 'true',
  trustProxy: Number(process.env.TRUST_PROXY ?? 1),
  // Requests per minute per signed-in session on the authenticated APIs (admin, portal, host, installer).
  // Optional password gate for a shared staging/preview URL (HTTP Basic, any user name). Empty = no gate.
  demoPassword: process.env.DEMO_PASSWORD ?? '',
  gateMaxFailures: Number(process.env.GATE_MAX_FAILURES ?? 20),
  apiRateLimit: Number(process.env.API_RATE_LIMIT ?? 600),
  runJobs: (process.env.RUN_JOBS ?? 'true') === 'true',
  cookieSecure: (process.env.COOKIE_SECURE ?? (isProd ? 'true' : 'false')) === 'true',
};
