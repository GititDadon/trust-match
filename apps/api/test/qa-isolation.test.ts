// QA finding 04: every kind of run uses its own database, and the server refuses a database of the wrong kind.
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const loadConfig = (env: Record<string, string>) => {
  try {
    execFileSync(process.execPath, ['--import', 'tsx', '-e', "await import('./src/config.ts')"], { env: { PATH: process.env.PATH!, ...env }, stdio: 'pipe' });
    return 'ok';
  } catch (e) { return String((e as { stderr?: Buffer }).stderr ?? e); }
};

describe('database isolation guards', () => {
  it('NODE_ENV=test refuses the demo database', () => {
    expect(loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'postgresql://tm:tm@localhost:5432/trustmatch' })).toMatch(/requires a dedicated \*_test database/);
  });
  it('NODE_ENV=test accepts a *_test database', () => {
    expect(loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'postgresql://tm:tm@localhost:5432/trustmatch_test' })).toBe('ok');
  });
  it.each(['trustmatch_test', 'trustmatch_e2e', 'trustmatch_load'])('production refuses the %s database', (db) => {
    expect(loadConfig({ NODE_ENV: 'production', DATABASE_URL: `postgresql://tm:tm@localhost:5432/${db}`, SESSION_SECRET: 'x', FIELD_ENCRYPTION_KEY: 'x', IP_HASH_SALT: 'x', PAYMENT_WEBHOOK_SECRET: 'x' })).toMatch(/Refusing to run in production/);
  });
});
