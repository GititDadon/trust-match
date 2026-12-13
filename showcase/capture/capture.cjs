// Showcase capture: real Trust Match screens (desktop 1440 @2x, mobile 390 @3x) from a running DEMO preview.
// Drives the real UI with Playwright (registration wizard, gallery search/filter, public card, portals, dashboard).
// Never captures passwords, OTP codes, the staff demo-credentials panel, terminals or GitHub.
// Usage: BASE=http://localhost:4000 JOIN=JOIN-XXXXXX node showcase/capture/capture.cjs
// Output: showcase/captures/*.png (+ manifest.json with element boxes used by the composition for taps/zooms).
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE ?? 'http://localhost:4000';
const OUT = path.resolve(__dirname, '../captures');
const ADV = process.env.ADV_PHONE ?? '0500000301';
const HOST = process.env.HOST_PHONE ?? '0500000201';
const NEW_PHONE = process.env.NEW_PHONE ?? `05000${String(Date.now()).slice(-5)}`; // fresh demo registrant each run
fs.mkdirSync(OUT, { recursive: true });
const MF = path.join(OUT, 'manifest.json');
const saveManifest = () => { fs.writeFileSync(MF, JSON.stringify(manifest, null, 1)); fs.writeFileSync(path.join(OUT, 'manifest.js'), 'window.MAN = ' + JSON.stringify(manifest) + ';\n'); };
const manifest = fs.existsSync(MF) ? JSON.parse(fs.readFileSync(MF, 'utf8')) : {};

// The yellow "Sandbox" strip is replaced in the video by a discreet "development preview · demo data" caption.
const CLEAN = `
  .__ribbon{display:none!important}
  *{caret-color:transparent!important}
  ::-webkit-scrollbar{display:none}
  html{scrollbar-width:none}
  [data-sonner-toaster],.toast-region{display:none!important}
`;
async function clean(page) {
  await page.evaluate((css) => {
    for (const el of document.querySelectorAll('div')) {
      const s = el.firstElementChild;
      if (s && s.tagName === 'SPAN' && s.textContent === 'Sandbox' && el.className.includes('bg-ink-900')) el.classList.add('__ribbon');
    }
    if (!document.getElementById('__clean')) { const st = document.createElement('style'); st.id = '__clean'; st.textContent = css; document.head.appendChild(st); }
  }, CLEAN);
}
async function settle(page, ms = 900) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await clean(page);
  // run scroll-reveal once so full-page captures have every section visible
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 400) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); } window.scrollTo(0, 0); });
  await page.waitForTimeout(ms);
  await clean(page);
}
async function shot(page, name, { full = false, boxes = {} } = {}) {
  await clean(page);
  const file = path.join(OUT, name + '.png');
  const overlays = [];
  if (full) {
    // Fixed/sticky bars (headers, bottom action bars) are captured separately and hidden in the full-page image,
    // so the composition can scroll the page smoothly underneath them like a real browser does.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    const bars = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll('body *').forEach((el) => {
        const cs = getComputedStyle(el);
        if ((cs.position === 'fixed' || cs.position === 'sticky') && cs.display !== 'none' && cs.visibility !== 'hidden') {
          const r = el.getBoundingClientRect();
          if (r.width > innerWidth * 0.6 && r.height > 20 && r.height < innerHeight * 0.4 && !el.parentElement.closest('[data-__bar]')) {
            el.setAttribute('data-__bar', String(out.length));
            out.push({ i: out.length, x: r.x, y: r.y, w: r.width, h: r.height, anchor: r.y + r.height / 2 > innerHeight / 2 ? 'bottom' : 'top' });
          }
        }
      });
      return out;
    });
    for (const b of bars) {
      const f = `${name}__bar${b.i}.png`;
      await page.locator(`[data-__bar="${b.i}"]`).screenshot({ path: path.join(OUT, f), animations: 'disabled' });
      overlays.push({ file: f, x: b.x, y: b.anchor === 'top' ? b.y : page.viewportSize().height - b.y - b.h, w: b.w, h: b.h, anchor: b.anchor });
    }
    await page.addStyleTag({ content: '[data-__bar]{visibility:hidden!important}' });
  }
  await page.screenshot({ path: file, fullPage: full, animations: 'disabled' });
  if (full) await page.addStyleTag({ content: '[data-__bar]{visibility:visible!important}' });
  const vp = page.viewportSize();
  const docH = await page.evaluate(() => document.documentElement.scrollHeight);
  const b = {};
  for (const [k, loc] of Object.entries(boxes)) {
    const bb = await loc.boundingBox().catch(() => null);
    if (bb) { const sy = full ? await page.evaluate(() => window.scrollY) : 0; b[k] = { x: bb.x, y: bb.y + sy, w: bb.width, h: bb.height }; }
  }
  manifest[name] = { w: vp.width, h: full ? docH : vp.height, vh: vp.height, full, boxes: b, overlays };
  saveManifest();
  process.stdout.write(`✓ ${name}\n`);
}

async function otpFromInbox(req, phone, since) {
  for (let i = 0; i < 40; i++) {
    const rows = (await (await req.get(`${BASE}/api/sandbox/inbox?phone=${phone}`)).json()).rows ?? [];
    const m = rows.find((r) => r.templateKey === 'otp_code' && Date.parse(r.createdAt) >= since - 2000) ?? rows.find((r) => /\b\d{6}\b/.test(r.body) && Date.parse(r.createdAt) >= since - 2000);
    const code = m?.body.match(/\b(\d{6})\b/)?.[1];
    if (code) return code;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('no OTP for ' + phone);
}
async function otpLogin(ctx, phone) {
  const page = await ctx.newPage();
  await page.goto(BASE + '/login');
  const csrf = async () => (await (await page.request.get(BASE + '/api/auth/me')).json()).csrf ?? '';
  const since = Date.now();
  await page.request.post(BASE + '/api/auth/otp/request', { data: { phone }, headers: { 'x-csrf-token': await csrf() } });
  const code = await otpFromInbox(page.request, phone, since);
  const r = await page.request.post(BASE + '/api/auth/otp/verify', { data: { phone, code }, headers: { 'x-csrf-token': await csrf() } });
  if (!r.ok()) throw new Error('otp verify failed ' + phone);
  await page.close();
}
async function staffLogin(ctx) {
  // API login (no UI): the staff login page lists demo credentials, which must never appear in the video.
  const page = await ctx.newPage();
  await page.goto(BASE + '/staff');
  await page.fill('input[type=email]', 'admin@demo.trustmatch.test');
  await page.fill('input[type=password]', process.env.STAFF_PASSWORD ?? 'Demo-Preview-2026');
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
  const desk = (o = {}) => browser.newContext({ locale: 'he-IL', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, reducedMotion: 'no-preference', ...o });
  const mob = (o = {}) => browser.newContext({ ...devices['iPhone 13'], locale: 'he-IL', viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, ...o });
  const only = process.argv[2];
  const want = (k) => !only || only.split(',').includes(k);

  // ── 1. Public landing page (desktop full page + mobile)
  if (want('landing')) {
    const c = await desk(); const p = await c.newPage();
    await p.goto(BASE + '/'); await settle(p, 1500);
    await shot(p, 'landing-desktop', { full: true });
    await c.close();
    const m = await mob(); const q = await m.newPage();
    await q.goto(BASE + '/'); await settle(q, 1500);
    await shot(q, 'landing-mobile', { full: true });
    await m.close();
  }

  // ── 2. Advertiser registration (mobile), started from a host's join QR
  if (want('register')) {
    const m = await mob(); const p = await m.newPage();
    const join = process.env.JOIN;
    await p.goto(BASE + (join ? `/j/${join}` : '/register'));
    await p.waitForURL(/\/register\/.+/); await settle(p, 1200);
    await shot(p, 'reg-01-landing', { full: true, boxes: { cta: p.getByRole('button', { name: 'בואו נתחיל' }) } });
    await p.getByRole('button', { name: 'בואו נתחיל' }).click(); await settle(p, 1000);
    await shot(p, 'reg-02-category', { boxes: { search: p.getByLabel('חיפוש תחום') } });
    await p.getByLabel('חיפוש תחום').fill('עיצוב'); await p.waitForTimeout(700); await clean(p);
    const tile = p.getByRole('button', { name: 'עיצוב פנים' });
    await shot(p, 'reg-03-category-search', { boxes: { tile } });
    await tile.click(); await p.waitForURL(/.*/); await p.getByText('הפרטים שלך').waitFor(); await settle(p, 600);
    await shot(p, 'reg-04-details-empty');
    const inputs = p.locator('main input, form input, input');
    await p.getByLabel('שם מלא').fill('נועה לוי');
    await p.getByLabel('שם העסק').fill('לוי – עיצוב פנים');
    await p.getByLabel('טלפון נייד').fill(NEW_PHONE.replace(/^(\d{3})/, '$1'));
    await p.getByLabel('דוא״ל').fill('noa@example.com');
    await p.waitForTimeout(400);
    await shot(p, 'reg-05-details-filled', { boxes: { next: p.getByRole('button', { name: 'המשך' }) } });
    const since = Date.now();
    await p.getByRole('button', { name: 'המשך' }).click();
    await p.getByText('אימות מספר הטלפון').waitFor(); await settle(p, 600);
    await shot(p, 'reg-06-verify'); // empty code boxes only – the code itself is never captured
    const code = await otpFromInbox(p.request, NEW_PHONE, since);
    const box = p.locator('input[inputmode="numeric"]').first();
    await box.click(); await p.keyboard.type(code);
    await p.getByText('בחירת מסלול').first().waitFor({ timeout: 15000 }); await settle(p, 900);
    await shot(p, 'reg-07-plan', { full: true });
    const plus = p.locator('button[aria-pressed]').filter({ hasText: 'כולל כרטיס דיגיטלי' }).first();
    await plus.click(); await p.waitForTimeout(700);
    await shot(p, 'reg-08-plan-selected', { full: true, boxes: { plus } });
    await p.getByRole('button', { name: 'המשך' }).click(); await p.getByText('הגלופה שלך').first().waitFor(); await settle(p, 900);
    await shot(p, 'reg-09-mockup', { full: true });
    { const board = p.locator('div.relative').filter({ has: p.getByText('הדמיה בלבד', { exact: true }) }).last();
      await board.screenshot({ path: path.join(OUT, 'plaque-board.png'), animations: 'disabled' });
      const bb = await board.boundingBox(); manifest['plaque-board'] = { w: bb.width, h: bb.height, boxes: {} }; }
    await p.getByRole('button', { name: 'המשך לבניית הכרטיס' }).click(); await p.getByText('נכיר את העסק שלך').waitFor(); await settle(p, 900);
    // answer: first option of every single/multi question, plus two services
    const cards = p.locator('div.grid > div').filter({ has: p.locator('button.rounded-full') });
    const n = await cards.count();
    for (let i = 0; i < n; i++) {
      const opts = cards.nth(i).locator('button.rounded-full');
      const k = await opts.count();
      for (let j = 0; j < Math.min(k, i === 0 ? 3 : 1); j++) { await opts.nth(j).click(); await p.waitForTimeout(120); }
    }
    await p.waitForTimeout(400);
    await shot(p, 'reg-10-questionnaire', { full: true });
    await p.getByRole('button', { name: 'המשך' }).click(); await p.getByText('תמונה לכרטיס').waitFor(); await settle(p, 800);
    await shot(p, 'reg-11-image');
    await p.getByRole('button', { name: 'המשך' }).click(); await p.getByText('כרטיס הביקור הדיגיטלי שלך').waitFor();
    await p.getByLabel('כותרת').waitFor({ timeout: 20000 }); await settle(p, 1000);
    await shot(p, 'reg-12-card-classic', { full: true });
    const t = (name) => p.locator('button[aria-pressed]').filter({ hasText: name }).first();
    await t('בולט').click(); await p.waitForTimeout(800);
    await shot(p, 'reg-13-card-bold', { boxes: { tpl: t('בולט') } });
    await t('חם').click(); await p.waitForTimeout(800);
    await shot(p, 'reg-14-card-warm', { boxes: { tpl: t('חם') } });
    await t('קלאסי').click(); await p.waitForTimeout(800);
    await shot(p, 'reg-15-card-classic-top', { boxes: { tpl: t('קלאסי') } });
    await p.getByRole('button', { name: /יצירת הכרטיס|שמירת השינויים/ }).click();
    await p.waitForTimeout(2500); await settle(p, 900);
    await shot(p, 'reg-16-card-done', { full: true });
    await m.close();
  }

  // ── 3. Staff control center (desktop)
  const staff = await desk(); await staffLogin(staff);
  if (want('admin')) {
    const p = await staff.newPage();
    for (const [name, url, full] of [['admin-dashboard', '/admin', true], ['admin-cards', '/admin/cards', false], ['admin-advertisers', '/admin/advertisers', false], ['admin-plaques', '/admin/plaques', false], ['admin-finance', '/admin/finance', false], ['admin-work', '/admin/work', false], ['admin-hosts', '/admin/hosts', false]]) {
      await p.goto(BASE + url); await settle(p, 2200);
      await shot(p, name, { full });
    }
    // gallery: default, search, filter
    await p.goto(BASE + '/admin/gallery'); await settle(p, 1800);
    const search = p.getByLabel('חיפוש בגלריה');
    await shot(p, 'gallery-01', { boxes: { search } });
    await search.click(); await p.keyboard.type('עיצוב', { delay: 60 }); await search.blur?.(); await p.keyboard.press('Tab');
    await p.waitForTimeout(1500); await clean(p);
    await shot(p, 'gallery-02-search', { boxes: { search } });
    await p.getByRole('button', { name: 'ניקוי החיפוש' }).click(); await p.waitForTimeout(1200);
    const chips = p.getByRole('group', { name: 'סינון לפי תחום' }).locator('button');
    const chip = chips.nth(2);
    await chip.click(); await p.waitForTimeout(1500); await clean(p);
    await shot(p, 'gallery-03-filter', { boxes: { chip } });
    await p.goto(BASE + '/admin/gallery?view=list'); await settle(p, 1800);
    await shot(p, 'gallery-04-list');
    await p.close();
  }

  // ── 4. Advertiser & host personal areas. One OTP login per phone (resend is rate-limited); the session is reused.
  let cardPath = null;
  const sessions = {};
  const sessionFor = async (phone) => {
    if (sessions[phone]) return sessions[phone];
    const f = path.join(require('os').tmpdir(), `showcase-${phone}.json`);
    if (fs.existsSync(f)) { const c = await desk({ storageState: f }); const me = await (await c.request.get(BASE + '/api/auth/me')).json().catch(() => ({})); await c.close(); if (me?.user || me?.kind) return (sessions[phone] = f); }
    const c = await desk(); await otpLogin(c, phone); await c.storageState({ path: f }); await c.close();
    return (sessions[phone] = f);
  };
  {
    const advS = await sessionFor(ADV);
    const a = await desk({ storageState: advS });
    const ap = await a.newPage(); await ap.goto(BASE + '/me');
    const me = await ap.evaluate(async () => (await fetch('/api/me/card')).json());
    cardPath = me.card?.url ? new URL(me.card.url, BASE).pathname : null;
    if (want('portal')) {
      for (const [name, url] of [['me-home-desktop', '/me'], ['me-card-desktop', '/me/card'], ['me-stats-desktop', '/me/stats']]) { await ap.goto(BASE + url); await settle(ap, 1800); await shot(ap, name, { full: true }); }
    }
    await a.close();
    if (want('portal')) {
      const m = await mob({ storageState: advS }); const mp = await m.newPage();
      for (const [name, url] of [['me-home-mobile', '/me'], ['me-stats-mobile', '/me/stats'], ['me-card-mobile', '/me/card']]) { await mp.goto(BASE + url); await settle(mp, 1800); await shot(mp, name, { full: true }); }
      await m.close();
      const hostS = await sessionFor(HOST);
      const h = await mob({ storageState: hostS }); const hp = await h.newPage();
      await hp.goto(BASE + '/host'); await settle(hp, 1800); await shot(hp, 'host-mobile', { full: true });
      await h.close();
      const hd = await desk({ storageState: hostS }); const hdp = await hd.newPage();
      await hdp.goto(BASE + '/host'); await settle(hdp, 1800); await shot(hdp, 'host-desktop', { full: true });
      await hd.close();
    }
  }
  if (want('card') && cardPath) {
    const m = await mob(); const p = await m.newPage();
    await p.goto(BASE + cardPath); await settle(p, 1500);
    await shot(p, 'card-mobile-top', { boxes: { wa: p.getByRole('link', { name: /WhatsApp/ }).first(), call: p.getByRole('link', { name: /חיוג/ }).first() } });
    // scrolled to the contact section: the sticky call/WhatsApp dock slides in, as on a real phone
    const SCROLL = 600;
    await p.evaluate((y) => window.scrollTo(0, y), SCROLL); await p.waitForTimeout(1500); await clean(p);
    const dock = p.locator('.dock');
    await shot(p, 'card-mobile-contact', { boxes: { wa: dock.locator('a', { hasText: 'WhatsApp' }).first(), call: dock.locator('a', { hasText: 'חיוג' }).first() } });
    manifest['card-mobile-contact'].scrollY = await p.evaluate(() => window.scrollY); saveManifest();
    await m.close();
    const d = await desk(); const q = await d.newPage();
    await q.goto(BASE + cardPath); await settle(q, 1500);
    await shot(q, 'card-desktop', { full: false });
    await d.close();
  }
  await staff.close();
  saveManifest();
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
