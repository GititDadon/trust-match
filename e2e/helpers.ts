import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const PHONES = { plus: '0500000301', basic: '0500000302', pendingInstall: '0500000304', pendingHost: '0500000305', host: '0500000201' } as const;
// Stored sessions written by auth.setup.ts.
export const STATE = { plus: 'e2e-results/.auth/plus.json', basic: 'e2e-results/.auth/basic.json', host: 'e2e-results/.auth/host.json', admin: 'e2e-results/.auth/admin.json', ops: 'e2e-results/.auth/ops.json' };
export const STAFF_PASSWORD = 'Demo-Preview-2026';

const toIntl = (p: string) => '+972' + p.replace(/^0/, '');

/** Latest simulated message to a phone from the sandbox inbox (preview only). */
export async function inbox(request: APIRequestContext, phone: string) {
  const r = await request.get(`/api/sandbox/inbox?phone=${phone}`);
  expect(r.ok()).toBeTruthy();
  return (await r.json()).rows as { body: string; templateKey: string; createdAt: string; toAddress: string }[];
}

/** Waits for an OTP sent after `since` and returns the code. */
export async function waitForOtp(request: APIRequestContext, phone: string, since: number) {
  for (let i = 0; i < 40; i++) {
    const rows = await inbox(request, phone);
    const m = rows.find((r) => r.templateKey === 'otp_code' && Date.parse(r.createdAt) >= since - 1000 && r.toAddress === toIntl(phone));
    const code = m?.body.match(/\b(\d{6})\b/)?.[1];
    if (code) return code;
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error(`No OTP for ${phone}`);
}

/** Requests an OTP, waiting out the resend cooldown if a code was sent recently. */
export async function requestOtp(request: APIRequestContext, phone: string) {
  for (let i = 0; i < 12; i++) {
    const since = Date.now();
    const r = await request.post('/api/auth/otp/request', { data: { phone } });
    expect(r.ok()).toBeTruthy();
    try { return await waitForOtpQuick(request, phone, since); } catch { await new Promise((res) => setTimeout(res, 5000)); }
  }
  throw new Error('OTP not issued');
}
async function waitForOtpQuick(request: APIRequestContext, phone: string, since: number) {
  for (let i = 0; i < 6; i++) {
    const rows = await inbox(request, phone);
    const m = rows.find((r) => r.templateKey === 'otp_code' && Date.parse(r.createdAt) >= since - 1000);
    const code = m?.body.match(/\b(\d{6})\b/)?.[1];
    if (code) return code;
    await new Promise((res) => setTimeout(res, 300));
  }
  throw new Error('not yet');
}

/** Signs an advertiser or host in through the real login screen (6-digit boxes). */
export async function loginByPhone(page: Page, phone: string) {
  await page.goto('/login');
  await page.getByLabel('מספר טלפון נייד').fill(phone);
  const since = Date.now();
  await page.getByRole('button', { name: 'שליחת קוד' }).click();
  await expect(page.getByRole('group', { name: 'קוד אימות' })).toBeVisible();
  let code: string;
  try { code = await waitForOtpQuick(page.request, phone, since); } catch { code = await requestOtp(page.request, phone); }
  await page.getByLabel('ספרה 1').fill(code); // fills all six boxes (autofill/paste path)
}

export async function loginStaff(page: Page, email: string) {
  await page.goto('/staff');
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(STAFF_PASSWORD);
  await page.locator('button[type=submit]').click();
  await page.waitForResponse((r) => r.url().includes('/api/auth/staff/login'));
  const code = await page.evaluate(async () => (await (await fetch('/api/auth/staff/2fa/demo-code')).json()).code);
  await page.locator('input').first().fill(String(code));
  await page.locator('button[type=submit]').first().click();
  await page.waitForURL(/\/admin/);
}

/** Calls the API from inside the page so that the session cookie and CSRF header are used. */
export async function pageApi<T = any>(page: Page, method: string, url: string, body?: unknown): Promise<{ status: number; body: T }> {
  return page.evaluate(async ({ method, url, body }) => {
    const me = await (await fetch('/api/auth/me')).json();
    const r = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-csrf-token': me.csrf ?? '' }, body: body === undefined ? undefined : JSON.stringify(body) });
    let b: any = null; try { b = await r.json(); } catch { /* empty */ }
    return { status: r.status, body: b };
  }, { method, url, body });
}
