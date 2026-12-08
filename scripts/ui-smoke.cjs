// Browser smoke test of every screen against a running preview with demo data (no assertions on pixels; fails on
// console errors, page errors or API 4xx/5xx other than 401). Usage: BASE=http://localhost:4000 node scripts/ui-smoke.cjs
// Needs Playwright + Chrome: npx playwright install chromium (or set CHROME=/path/to/chrome).
const { chromium } = (() => { try { return require('playwright'); } catch { return require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright'); } })();
const BASE = process.env.BASE ?? 'http://localhost:4000';
const SHOTS = process.env.SHOTS ?? '/tmp/trustmatch-shots';
require('fs').mkdirSync(SHOTS, { recursive: true });
(async () => {
  const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'he-IL' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${page.url()}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${page.url()}] PAGEERROR ${e.message}`));
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400 && r.status() !== 401) errors.push(`[${page.url()}] HTTP ${r.status()} ${r.url()}`); });
  // staff login via UI
  await page.goto(BASE + '/staff'); await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/00-staff-login.png` });
  await page.fill('input[type=email]', 'admin@demo.trustmatch.test');
  await page.fill('input[type=password]', 'Demo-Preview-2026');
  await page.click('button[type=submit]');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SHOTS}/01-2fa.png` });
  const code = await page.evaluate(async () => (await (await fetch('/api/auth/staff/2fa/demo-code')).json()).code);
  const inp = page.locator('input').first();
  await inp.fill(String(code));
  await page.locator('button[type=submit]').first().click();
  await page.waitForTimeout(2000);
  const routes = process.argv.slice(2).length ? process.argv.slice(2) : ['/admin', '/admin/work', '/admin/work?tab=approvals', '/admin/hosts', '/admin/advertisers', '/admin/requests', '/admin/plaques', '/admin/inventory', '/admin/installations', '/admin/catalog', '/admin/finance', '/admin/finance?tab=failed', '/admin/finance?tab=documents', '/admin/finance?tab=sandbox', '/admin/payouts', '/admin/messages', '/admin/messages?tab=log', '/admin/messages?tab=bulk', '/admin/settings', '/admin/settings?tab=plans', '/admin/settings?tab=agreements', '/admin/users', '/admin/audit'];
  let i = 2;
  for (const r of routes) {
    await page.goto(BASE + r);
    await page.waitForTimeout(1300);
    const name = String(i++).padStart(2, '0') + r.replace(/[/?=&]/g, '_');
    await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
  }
  // drill into first host / advertiser / plaque / category
  for (const [list, pat] of [['/admin/hosts', '/admin/hosts/'], ['/admin/advertisers', '/admin/advertisers/'], ['/admin/plaques', '/admin/plaques/'], ['/admin/catalog', '/admin/catalog/']]) {
    await page.goto(BASE + list); await page.waitForTimeout(1200);
    const row = page.locator('tbody tr, a[href^="' + pat + '"]').first();
    if (await row.count()) { await row.click(); await page.waitForTimeout(1500); await page.screenshot({ path: `${SHOTS}/${String(i++).padStart(2, '0')}-detail${list.replace(/\//g, '_')}.png` }); }
  }
  console.log('URL at end', page.url());
  console.log(errors.join('\n') || 'NO ERRORS'); if (errors.length) process.exitCode = 1;
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
