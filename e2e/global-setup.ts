import { request } from '@playwright/test';

/** Fails fast with a clear message when the server under test is not running in preview mode. */
export default async function globalSetup() {
  const base = process.env.BASE ?? 'http://localhost:4100';
  const ctx = await request.newContext({ baseURL: base });
  const h = await ctx.get('/healthz').catch(() => null);
  if (!h || !h.ok()) throw new Error(`Server not reachable at ${base}. Run: bash scripts/e2e.sh`);
  const inbox = await ctx.get('/api/sandbox/inbox');
  if (!inbox.ok()) throw new Error('Sandbox inbox is disabled: E2E tests need a preview-mode server (never production).');
  await ctx.dispose();
}
