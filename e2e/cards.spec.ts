import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { inbox, pageApi, waitForOtp, STATE, STAFF_PASSWORD } from './helpers';

// Digital business card, end to end in the browser: create during registration → success screen with the permanent
// link → survives refresh → listed in the control center → private until published → installation publishes it →
// QR leads to it → advertiser edits appear on the same link → copy / WhatsApp share → no browser errors.

const BIZ = 'סטודיו כרטיס E2E';
let cardUrl = '';
let slug = '';
let regPhone = '';
let resumePath = '';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`PAGEERROR ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  return errors;
}

async function staffRequest(request: APIRequestContext, email: string) {
  const r = await request.post('/api/auth/staff/login', { data: { email, password: STAFF_PASSWORD } });
  expect(r.ok()).toBeTruthy();
  const csrf = (await r.json()).csrf as string;
  const code = (await (await request.get('/api/auth/staff/2fa/demo-code')).json()).code;
  const v = await request.post('/api/auth/staff/2fa/verify', { data: { code: String(code) }, headers: { 'x-csrf-token': csrf } });
  expect(v.ok()).toBeTruthy();
  return (await (await request.get('/api/auth/me')).json()).csrf as string;
}

test.describe.serial('digital business card', () => {
  test('created during registration: success screen, permanent link, private preview, survives refresh', async ({ browser }) => {
    test.setTimeout(120_000);
    const admin = await browser.newContext({ storageState: STATE.admin });
    const ap = await admin.newPage();
    await ap.goto('/admin');
    const hosts = await pageApi(ap, 'GET', '/api/admin/hosts?q=' + encodeURIComponent('מכולת השכונה'));
    const hostRow = (hosts.body.rows ?? hosts.body).find((h: any) => h.businessName === 'מכולת השכונה');
    const host = await pageApi(ap, 'GET', `/api/admin/hosts/${hostRow.id}`);
    const joinUrl: string = host.body.joinUrl;
    await admin.close();

    const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    await page.goto(new URL(joinUrl).pathname);
    await page.getByRole('button', { name: 'בואו נתחיל' }).click();
    await page.getByPlaceholder(/חיפוש/).fill('עיצוב פנים');
    await page.getByRole('button', { name: 'עיצוב פנים' }).click();
    regPhone = '054' + String(Date.now()).slice(-7);
    await page.getByLabel('שם מלא').fill('מיכל כרטיס');
    await page.getByLabel('שם העסק').fill(BIZ);
    await page.getByLabel('טלפון נייד').fill(regPhone);
    const since = Date.now();
    await page.getByRole('button', { name: 'המשך' }).click();
    await page.getByLabel('ספרה 1').fill(await waitForOtp(page.request, regPhone, since));
    await expect(page.getByText('בחירת מסלול')).toBeVisible();
    await page.locator('button', { hasText: 'פלוס' }).first().click();
    await page.getByRole('button', { name: 'המשך' }).click();
    await page.getByRole('button', { name: 'המשך לבניית הכרטיס' }).click();
    await page.getByPlaceholder('הוספת שירות').fill('תכנון מטבחים');
    await page.getByRole('button', { name: 'הוספה' }).click();
    await page.getByRole('button', { name: 'המשך' }).click();
    await page.getByRole('button', { name: 'המשך' }).click(); // image step: keep the profession icon
    await expect(page.getByText('כרטיס הביקור הדיגיטלי שלך')).toBeVisible();
    await page.getByLabel('תיאור קצר').fill('עיצוב פנים לבתים ולמשרדים – תיאור E2E');
    await page.getByRole('button', { name: 'יצירת הכרטיס' }).click();

    // Success screen, only after the server saved the card
    await expect(page.getByRole('heading', { name: 'כרטיס הביקור שלך נוצר בהצלחה!' })).toBeVisible();
    const linkEl = page.getByTestId('card-url');
    await expect(linkEl).toContainText('/c/');
    cardUrl = 'https://' + (await linkEl.innerText()).trim();
    slug = cardUrl.split('/c/')[1]!;
    await expect(page.getByRole('link', { name: 'שיתוף בוואטסאפ' })).toHaveAttribute('href', new RegExp(`^https://wa\\.me/\\?text=.*${encodeURIComponent('/c/' + slug).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    await page.getByRole('button', { name: 'העתקת קישור' }).click();
    await expect(page.getByText('הקישור הועתק')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`/c/${slug}`);

    // "View full card" opens the private preview of the real page
    const [full] = await Promise.all([ctx.waitForEvent('page'), page.getByRole('link', { name: 'צפייה בכרטיס המלא' }).click()]);
    await full.waitForLoadState();
    await expect(full.getByText('תצוגה מקדימה פרטית')).toBeVisible();
    await expect(full.getByRole('heading', { name: BIZ })).toBeVisible();
    await expect(full.getByText('תיאור E2E')).toBeVisible();
    await full.close();

    // Not public yet (no installation): a stranger gets "not found"
    const stranger = await page.request.get(`/c/${slug}`, { headers: { cookie: '' } });
    expect(stranger.status()).toBe(404);

    // Refresh: the card is still there (stored on the server, not in React state)
    await page.reload();
    await expect(page.getByRole('heading', { name: 'כרטיס הביקור שלך נוצר בהצלחה!' })).toBeVisible();
    await expect(page.getByTestId('card-url')).toContainText(`/c/${slug}`);
    resumePath = new URL(page.url()).pathname; // the registrant's personal resume link
    expect(resumePath).toMatch(/^\/register\/\w+/);
    await page.getByRole('button', { name: 'המשך להשלמת ההרשמה' }).click();
    await expect(page.getByText(`/c/${slug}`)).toBeVisible();
    await page.getByRole('button', { name: 'שליחת הבקשה לבית העסק' }).click();
    await expect(page.getByText(/הבקשה נשלחה ל/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'כרטיס הביקור שלך' })).toBeVisible();
    await expect(page.getByTestId('card-url')).toContainText(`/c/${slug}`);
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('appears in the control center list at once, with its link and status', async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: STATE.admin });
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    await page.goto('/admin');
    await page.getByRole('link', { name: 'כרטיסי ביקור' }).click();
    await expect(page.getByRole('heading', { name: 'כרטיסי ביקור' })).toBeVisible();
    await page.getByLabel('חיפוש כרטיס').fill(BIZ);
    await page.getByLabel('חיפוש כרטיס').press('Enter');
    const row = page.locator('tr', { hasText: BIZ });
    await expect(row).toBeVisible();
    await expect(row).toContainText('עיצוב פנים');
    await expect(row).toContainText('פלוס');
    await expect(row).toContainText('טיוטה');
    await expect(row).toContainText(`/c/${slug}`);
    await row.click();
    await expect(page.getByRole('heading', { name: BIZ })).toBeVisible();
    await expect(page.getByText(/יפורסם אוטומטית בכתובת הקבועה/)).toBeVisible();
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('installation publishes it; the plaque QR opens it; staff can take it down and back up', async ({ browser, request }) => {
    test.setTimeout(120_000);
    // host approval + payment
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    let link = '';
    for (let i = 0; i < 20 && !link; i++) {
      const msg = (await inbox(page.request, '0500000201')).find((m) => m.templateKey === 'host_approval_request' && m.body.includes('מיכל כרטיס'));
      link = msg?.body.match(/https?:\/\/\S+\/a\/\S+/)?.[0] ?? '';
      if (!link) await page.waitForTimeout(500);
    }
    await page.goto(new URL(link).pathname);
    await page.getByRole('button', { name: 'כן, אני מאשר/ת' }).click();
    await expect(page.getByText('אישרת את ההצטרפות')).toBeVisible();

    const adminCtx = await browser.newContext({ storageState: STATE.admin });
    const ap = await adminCtx.newPage();
    await ap.goto('/admin');
    await page.goto(resumePath);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: /והשלמת ההרשמה/ }).click();
    await page.waitForURL(/\/sandbox\/pay\//);
    await page.getByLabel('מספר כרטיס').fill('4242 4242 4242 4242');
    await page.getByRole('button', { name: /^תשלום/ }).click();
    await expect(page.getByText('ברוכים הבאים ל-Trust Match')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('card-url')).toContainText(`/c/${slug}`);

    // installation: assign → installer photo + done → final approval by a different person
    const cards = await pageApi(ap, 'GET', `/api/admin/cards?q=${encodeURIComponent(BIZ)}`);
    const card = cards.body.rows[0];
    const adv = await pageApi(ap, 'GET', `/api/admin/advertisers/${card.advertiserId}`);
    const subId = adv.body.advertiser.subscriptions[0].id;
    const inst = await pageApi(ap, 'GET', '/api/admin/installations?all=1');
    const tasks = [...inst.body.unbatched, ...inst.body.batches.flatMap((b: any) => b.tasks)];
    const task = tasks.find((t: any) => t.subscriptionId === subId && ['PLANNED', 'ASSIGNED'].includes(t.status));
    expect(task).toBeTruthy();
    const installer = inst.body.installers[0];
    expect((await pageApi(ap, 'POST', '/api/admin/installations/assign', { taskIds: [task.id], installerId: installer.id })).status).toBe(200);
    const csrf = await staffRequest(request, 'installer@demo.trustmatch.test');
    const jpg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64');
    const photo = await request.post(`/api/installer/tasks/${task.id}/photo`, { headers: { 'x-csrf-token': csrf }, multipart: { photo: { name: 'p.jpg', mimeType: 'image/jpeg', buffer: jpg } } });
    expect(photo.ok()).toBeTruthy();
    const done = await request.post(`/api/installer/tasks/${task.id}/done`, { headers: { 'x-csrf-token': csrf }, data: { photoFileId: (await photo.json()).fileId } });
    expect(done.ok()).toBeTruthy();
    const approvals = await pageApi(ap, 'GET', '/api/admin/approvals');
    const ar = approvals.body.find((a: any) => a.type === 'INSTALL_FINAL' && a.entityId === task.id);
    expect((await pageApi(ap, 'POST', `/api/admin/approvals/${ar.id}`, { decision: 'APPROVE' })).status).toBe(200);

    // published at the same address; QR → card (source "plaque")
    const pub = await browser.newContext();
    const pp = await pub.newPage();
    const errors = watchErrors(pp);
    await pp.goto(`/c/${slug}`);
    await expect(pp.getByRole('heading', { name: BIZ })).toBeVisible();
    await expect(pp.getByText('תצוגה מקדימה')).toHaveCount(0);
    await expect(pp.getByRole('listitem').filter({ hasText: 'תכנון מטבחים' })).toBeVisible();
    await expect(pp.locator('a[href^="https://wa.me/"]').first()).toBeVisible();
    await expect(pp.locator('a[data-ch="WEBSITE"]')).toHaveCount(0); // no website given → no website button
    const detail = await pageApi(ap, 'GET', `/api/admin/advertisers/${card.advertiserId}`);
    const code = detail.body.advertiser.assignments.find((x: any) => !x.endedAt).plaque.code;
    const scan = await pp.request.get(`/q/${code}`, { maxRedirects: 0 });
    expect(scan.status()).toBe(302);
    expect(scan.headers().location).toMatch(new RegExp(`/c/${slug}\\?src=plaque$`));
    const r = await new AxeBuilder({ page: pp }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(r.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? '')).map((v) => v.id)).toEqual([]);

    // staff take it down → neutral page; publish again → back
    await ap.goto(`/admin/cards/${card.id}`);
    await ap.getByRole('button', { name: 'השבתה' }).click();
    await ap.getByLabel(/סיבת ההשבתה/).fill('בדיקת השבתה');
    await ap.getByRole('button', { name: 'השבתה' }).last().click();
    await expect(ap.getByText('מושבת').first()).toBeVisible();
    await pp.goto(`/c/${slug}`);
    await expect(pp.getByRole('heading', { name: BIZ })).toHaveCount(0);
    await ap.getByRole('button', { name: 'פרסום' }).click();
    await ap.getByLabel(/סיבה/).fill('פרסום מחדש');
    await ap.getByRole('button', { name: 'פרסום' }).last().click();
    await expect(ap.getByText('מפורסם').first()).toBeVisible();
    await pp.goto(`/c/${slug}`);
    await expect(pp.getByRole('heading', { name: BIZ })).toBeVisible();
    expect(errors).toEqual([]);
    await Promise.all([pub.close(), adminCtx.close(), ctx.close()]);
  });

  test('advertiser edits in "My card" show on the same public link', async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: STATE.plus, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    await page.goto('/me/card');
    await expect(page.getByRole('heading', { name: 'כרטיס הביקור שלי' })).toBeVisible();
    const url = (await page.getByTestId('card-url').innerText()).trim();
    const mySlug = url.split('/c/')[1]!;
    await expect(page.getByText('פעילות הכרטיס')).toBeVisible();
    await expect(page.getByText('כניסות מהגלופה')).toBeVisible();
    await expect(page.getByText('כניסות משיתוף')).toBeVisible();
    const stamp = `עדכון E2E ${Date.now()}`;
    await page.getByLabel('תיאור העסק').fill(stamp);
    await page.getByRole('tab', { name: 'קשר וקישורים' }).or(page.getByRole('button', { name: 'קשר וקישורים' })).first().click();
    await page.getByLabel('אתר').fill('https://example.com');
    await page.getByRole('button', { name: 'שמירה ופרסום' }).click();
    await expect(page.getByText('הכרטיס הציבורי עודכן. הקישור הקבוע לא השתנה.')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('card-url')).toContainText(`/c/${mySlug}`);
    const pub = await page.request.get(`/c/${mySlug}`);
    const html = await pub.text();
    expect(html).toContain(stamp);
    expect(html).toContain('data-ch="WEBSITE"');
    await page.getByRole('button', { name: 'העתקת קישור' }).click();
    await expect(page.getByText('הקישור הועתק')).toBeVisible();
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('a BASIC advertiser has no card editor and cannot reach the card API', async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: STATE.basic });
    const page = await ctx.newPage();
    await page.goto('/me/card');
    await expect(page.getByRole('heading', { name: 'כרטיס הביקור שלי' })).toHaveCount(0);
    const r = await pageApi(page, 'PUT', '/api/me/card', { data: { fullName: 'ניסיון', phone: '0500000000' } });
    expect(r.status).toBe(403);
    expect((await pageApi(page, 'GET', '/api/admin/cards')).status).toBe(403);
    await ctx.close();
  });
});
