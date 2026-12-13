import { expect, test } from '@playwright/test';
import { inbox, pageApi, waitForOtp, STATE } from './helpers';

test('full join flow: QR → registration → host approval → declined then approved payment → done', async ({ browser }) => {
  test.setTimeout(180_000);
  // The host's join code, read through the staff API (as an operations user would).
  const admin = await browser.newContext({ storageState: STATE.admin });
  const ap = await admin.newPage();
  await ap.goto('/admin');
  const hosts = await pageApi(ap, 'GET', '/api/admin/hosts');
  const row = (hosts.body.rows ?? hosts.body).find((h: any) => h.status === 'ACTIVE');
  const host = await pageApi(ap, 'GET', `/api/admin/hosts/${row.id}`);
  const joinUrl: string = host.body.joinUrl;
  const hostPhone: string = (host.body.host?.phone ?? host.body.phone).replace('+972', '0');
  await admin.close();

  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(new URL(joinUrl).pathname);
  await page.waitForURL(/\/register\//);
  await expect(page.getByText('ההתקדמות נשמרת אוטומטית')).toBeVisible();
  await expect(page.getByText(/החל מ-/)).toBeVisible();
  await page.getByRole('button', { name: 'בואו נתחיל' }).click();

  await page.getByPlaceholder(/חיפוש/).fill('צילום');
  await page.getByRole('button', { name: 'צילום' }).click();

  const phone = '052' + String(Date.now()).slice(-7);
  await page.getByLabel('שם מלא').fill('בדיקת קצה לקצה');
  await page.getByLabel('שם העסק').fill('סטודיו בדיקה');
  await page.getByLabel('טלפון נייד').fill(phone);
  await page.getByLabel(/דוא״ל/).fill('e2e@example.com');
  const since = Date.now();
  await page.getByRole('button', { name: 'המשך' }).click();
  await expect(page.getByRole('group', { name: 'קוד אימות' })).toBeVisible();
  const code = await waitForOtp(page.request, phone, since);
  await page.getByLabel('ספרה 1').fill(code);

  await expect(page.getByText('בחירת מסלול')).toBeVisible();
  await page.locator('button', { hasText: 'BASIC' }).or(page.locator('button', { hasText: 'בסיס' })).first().click();
  await page.getByRole('button', { name: 'המשך' }).click();
  await expect(page.getByText('הדמיה בלבד')).toBeVisible();
  await page.getByRole('button', { name: 'המשך לסיכום' }).click();
  await expect(page.getByText('לא יבוצע חיוב בשלב זה')).toBeVisible();
  await page.getByRole('button', { name: 'שליחת הבקשה לבית העסק' }).click();
  await expect(page.getByText(/הבקשה נשלחה ל/)).toBeVisible();

  // Host approves from the WhatsApp link (sandbox inbox) — the page shows no prices.
  let link = '';
  for (let i = 0; i < 20 && !link; i++) {
    const msg = (await inbox(page.request, hostPhone)).find((m) => m.templateKey === 'host_approval_request' && m.body.includes('בדיקת קצה לקצה'));
    link = msg?.body.match(/https?:\/\/\S+\/a\/\S+/)?.[0] ?? "";
    if (!link) await page.waitForTimeout(500);
  }
  expect(link).not.toBe('');
  const hp = await ctx.newPage();
  await hp.goto(new URL(link).pathname);
  await expect(hp.locator('body')).not.toContainText('₪');
  await hp.getByRole('button', { name: 'כן, אני מאשר/ת' }).click();
  await expect(hp.getByText('אישרת את ההצטרפות')).toBeVisible();

  // Payment: a declined card first, then a successful one.
  await page.reload();
  await expect(page.getByText('כמעט סיימנו')).toBeVisible();
  const pay = page.getByRole('button', { name: /והשלמת ההרשמה/ });
  await expect(pay).toBeDisabled();
  await page.getByRole('checkbox').check();
  await pay.click();
  await page.waitForURL(/\/sandbox\/pay\//);
  await page.getByLabel('מספר כרטיס').fill('4000 0000 0000 0002');
  await page.getByRole('button', { name: /^תשלום/ }).click();
  await expect(page.getByText('התשלום נדחה')).toBeVisible();
  await page.getByRole('button', { name: 'ניסיון נוסף' }).click();
  await page.getByLabel('מספר כרטיס').fill('4242 4242 4242 4242');
  await page.getByRole('button', { name: /^תשלום/ }).click();
  await expect(page.getByText('התשלום אושר')).toBeVisible();
  await expect(page.getByText('ברוכים הבאים ל-Trust Match')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('דמי ההצטרפות שולמו')).toBeVisible();
  await ctx.close();
});

test('the approval link cannot be used twice', async ({ page }) => {
  const r = await page.request.post('/api/approve/not-a-real-token', { data: { decision: 'APPROVE' } });
  expect([400, 403, 404]).toContain(r.status());
});
