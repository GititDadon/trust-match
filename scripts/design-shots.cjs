// Design review screenshots: every main screen at 375 / 390 / 768 / 1024 / 1440 / 1920 px against a running preview
// with demo data. Also reports horizontal overflow per screen and width (non-zero exit when any page scrolls sideways).
// Usage: BASE=http://localhost:4000 OUT=design-screenshots/after node scripts/design-shots.cjs [screen-name-filter]
// Read-only apart from: logging in (OTP via the sandbox inbox) and one abandoned registration draft for the join screens.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE ?? 'http://localhost:4000';
const OUT = path.resolve(process.env.OUT ?? 'design-screenshots/after');
const WIDTHS = (process.env.WIDTHS ?? '375,390,768,1024,1440,1920').split(',').map(Number);
const FILTER = process.argv[2];
const ADV = '0500000301';
const HOST = '0500000201';

async function otpLogin(ctx, phone) {
  const page = await ctx.newPage();
  await page.goto(BASE + '/login');
  const since = Date.now();
  const csrf = async () => (await (await page.request.get(BASE + '/api/auth/me')).json()).csrf ?? '';
  for (let attempt = 0; attempt < 12; attempt++) {
    await page.request.post(BASE + '/api/auth/otp/request', { data: { phone }, headers: { 'x-csrf-token': await csrf() } });
    for (let i = 0; i < 10; i++) {
      const rows = (await (await page.request.get(`${BASE}/api/sandbox/inbox?phone=${phone}`)).json()).rows;
      const m = rows.find((r) => r.templateKey === 'otp_code' && Date.parse(r.createdAt) >= since - 1000);
      const code = m?.body.match(/\b(\d{6})\b/)?.[1];
      if (code) {
        const r = await page.request.post(BASE + '/api/auth/otp/verify', { data: { phone, code }, headers: { 'x-csrf-token': await csrf() } });
        if (r.ok()) { await page.close(); return; }
      }
      await page.waitForTimeout(400);
    }
    await page.waitForTimeout(5000); // resend cooldown
  }
  throw new Error('no OTP for ' + phone);
}

async function staffLogin(ctx) {
  const page = await ctx.newPage();
  await page.goto(BASE + '/staff');
  await page.fill('input[type=email]', 'admin@demo.trustmatch.test');
  await page.fill('input[type=password]', 'Demo-Preview-2026');
  await page.click('button[type=submit]');
  await page.waitForResponse((r) => r.url().includes('/api/auth/staff/login'));
  const code = await page.evaluate(async () => (await (await fetch('/api/auth/staff/2fa/demo-code')).json()).code);
  await page.locator('input').first().fill(String(code));
  await page.locator('button[type=submit]').first().click();
  await page.waitForURL(/\/admin/);
  await page.close();
}

(async () => {
  const browser = await chromium.launch();
  const mk = (storageState) => browser.newContext({ locale: 'he-IL', deviceScaleFactor: Number(process.env.DSF ?? 1), storageState });
  // Reuse saved OTP sessions between runs (OTP requests are capped per phone per hour).
  const saved = (k) => { const f = path.join(require('os').tmpdir(), `design-shots-${k}.json`); return fs.existsSync(f) ? f : undefined; };
  const otpCtx = async (k, phone, kind) => {
    let c = await mk(saved(k));
    const me = await (await c.request.get(BASE + '/api/auth/me')).json().catch(() => ({}));
    if ((me?.user?.kind ?? me?.kind) !== kind) { await c.close(); c = await mk(); await otpLogin(c, phone); await c.storageState({ path: path.join(require('os').tmpdir(), `design-shots-${k}.json`) }); }
    return c;
  };
  const ctx = { anon: await mk(), adv: await otpCtx('adv', ADV, 'ADVERTISER'), host: await otpCtx('host', HOST, 'HOST'), staff: await mk() };
  await staffLogin(ctx.staff);

  // Lookups for detail pages and the public card.
  const sp = await ctx.staff.newPage(); await sp.goto(BASE + '/admin');
  const j = (u) => sp.evaluate(async (u) => (await fetch(u)).json(), u);
  const advs = await j('/api/admin/advertisers');
  const advRows = advs.rows ?? advs;
  const advId = advRows.find((a) => a.phone?.includes('0000301') || a.contactPhone?.includes('0000301'))?.id ?? advRows[0]?.id;
  const hosts = await j('/api/admin/hosts'); const hostId = (hosts.rows ?? hosts)[0]?.id;
  await sp.close();
  const ap = await ctx.adv.newPage(); await ap.goto(BASE + '/me');
  const me = await ap.evaluate(async () => (await fetch('/api/me/card')).json());
  const cardPath = me.card?.url ? new URL(me.card.url, BASE).pathname : null;
  await ap.close();
  // One registration draft, reused for every width.
  const rp = await ctx.anon.newPage(); await rp.goto(BASE + '/register'); await rp.waitForURL(/\/register\/.+/); const regPath = new URL(rp.url()).pathname; await rp.close();
  const setStep = async (step) => { const p = await ctx.anon.newPage(); await p.goto(BASE + '/'); await p.evaluate(async ({ regPath, step }) => { const me = await (await fetch('/api/auth/me')).json(); await fetch('/api' + regPath + '/step', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': me.csrf ?? '' }, body: JSON.stringify({ step }) }); }, { regPath, step }); await p.close(); };

  const screens = [
    ['public-home', 'anon', '/'],
    ['login', 'anon', '/login'],
    ['staff-login', 'anon', '/staff'],
    ['register-landing', 'anon', regPath, () => setStep('landing')],
    ['register-plan', 'anon', regPath, () => setStep('plan')],
    ['public-card', 'anon', cardPath],
    ['me-home', 'adv', '/me'],
    ['me-card', 'adv', '/me/card'],
    ['me-stats', 'adv', '/me/stats'],
    ['me-subscription', 'adv', '/me/subscription'],
    ['host', 'host', '/host'],
    ['admin-dashboard', 'staff', '/admin'],
    ['admin-work', 'staff', '/admin/work'],
    ['admin-advertisers', 'staff', '/admin/advertisers'],
    ['admin-advertiser-detail', 'staff', advId && `/admin/advertisers/${advId}`],
    ['admin-hosts', 'staff', '/admin/hosts'],
    ['admin-host-detail', 'staff', hostId && `/admin/hosts/${hostId}`],
    ['admin-cards', 'staff', '/admin/cards'],
    ['admin-gallery', 'staff', '/admin/gallery'],
    ['admin-gallery-list', 'staff', '/admin/gallery?view=list'],
    ['admin-plaques', 'staff', '/admin/plaques'],
    ['admin-finance', 'staff', '/admin/finance'],
    ['admin-settings', 'staff', '/admin/settings'],
  ].filter(([n, , p]) => p && (!FILTER || n.includes(FILTER)));

  const overflow = [];
  for (const [name, who, url, before] of screens) {
    if (before) await before();
    const page = await ctx[who].newPage();
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w, height: w < 768 ? 844 : w < 1440 ? 1024 : 1000 });
      await page.goto(BASE + url, { waitUntil: 'networkidle' });
      // Scroll through once so scroll-reveal sections and count-up numbers settle before the full-page capture.
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo(0, 0); });
      await page.waitForTimeout(1200);
      const sw = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (sw > 1) {
        const who = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).slice(-3).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 60)}`).join(' | '));
        overflow.push(`${name}@${w}: +${sw}px  (${who})`);
      }
      const dir = path.join(OUT, String(w)); fs.mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
      // FOLD=1: also the first screen only (what is visible without scrolling), for above-the-fold comparisons.
      if (process.env.FOLD) await page.screenshot({ path: path.join(dir, `${name}-fold.png`) });
    }
    await page.close();
    process.stdout.write(`✓ ${name}\n`);
  }
  console.log(overflow.length ? 'HORIZONTAL OVERFLOW:\n' + overflow.join('\n') : 'no horizontal overflow');
  if (overflow.length) process.exitCode = 1;
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
