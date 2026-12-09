import { expect, test } from '@playwright/test';
import { pageApi, STATE } from './helpers';

test.describe('advertiser personal area (PLUS)', () => {
  test.use({ storageState: STATE.plus });
  test.beforeEach(async ({ page }) => { await page.goto('/me'); });

  test('home shows greeting, plan, plaque and the activity disclaimer', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /^שלום עו/ })).toBeVisible();
    await expect(page.getByText('מסלול פלוס').or(page.getByText(/מסלול PLUS/))).toBeVisible();
    await expect(page.getByText('מזהה גלופה')).toBeVisible();
    await expect(page.getByText(/PLQ[A-Z0-9]{5,}/).first()).toBeVisible();
    await expect(page.getByText('סריקות ולחיצות אינן מעידות על עסקאות')).toBeVisible();
  });

  test('card editor: tabs, LinkedIn and address are saved and shown on the public card', async ({ page }) => {
    await page.goto('/me/card');
    await page.getByRole('button', { name: 'קישורים' }).click();
    const li = `https://linkedin.com/in/e2e-${Date.now()}`;
    await page.getByLabel('לינקדאין').fill(li);
    await page.getByRole('button', { name: 'שירותים' }).click();
    await page.getByLabel('כתובת').fill('רחוב הבדיקות 1, תל אביב');
    await expect(page.getByText('יש שינויים שטרם פורסמו')).toBeVisible();
    await page.getByRole('button', { name: 'שמירה ופרסום' }).click();
    await expect(page.getByText('הכרטיס נשמר ופורסם')).toBeVisible();
    const card = await pageApi(page, 'GET', '/api/me/card');
    expect(card.body.card.data.linkedin).toBe(li);
    expect(card.body.card.data.address).toContain('הבדיקות');
    const pub = await page.request.get(`/c/${card.body.card.slug}`);
    expect(pub.status()).toBe(200);
    const html = await pub.text();
    expect(html).toContain('linkedin.com/in/e2e-');
    expect(html).toContain('og:title');
  });

  test('a draft that failed to save survives a reload', async ({ page }) => {
    await page.goto('/me/card');
    await page.route('**/api/me/card', (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":{"message":"שירות לא זמין"}}' }) : r.continue()));
    await page.getByLabel('כותרת מקצועית').fill('כותרת שלא נשמרה');
    await page.getByRole('button', { name: 'שמירה ופרסום' }).click();
    await expect(page.getByText(/הטיוטה נשמרה במכשיר/)).toBeVisible();
    await page.unroute('**/api/me/card');
    await page.reload();
    await expect(page.getByLabel('כותרת מקצועית')).toHaveValue('כותרת שלא נשמרה');
    await page.getByRole('button', { name: 'ביטול שינויים' }).click();
  });

  test('statistics: presets, custom range and source breakdown', async ({ page }) => {
    await page.goto('/me/stats');
    await expect(page.getByText('לפי מקור')).toBeVisible();
    await expect(page.getByText('שמירות איש קשר (vCard)')).toBeVisible();
    await page.getByRole('button', { name: '3 חודשים' }).click();
    await expect(page.getByRole('button', { name: '3 חודשים' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'מותאם' }).click();
    await expect(page.getByLabel('מתאריך')).toBeVisible();
    await expect(page.getByText(/אינם מעידים על לקוחות או עסקאות/)).toBeVisible();
  });

  test('statistics API rejects ranges over a year and malformed dates', async ({ page }) => {
    expect((await pageApi(page, 'GET', '/api/me/stats?from=2020-01-01&to=2026-01-01')).status).toBe(400);
    expect((await pageApi(page, 'GET', '/api/me/stats?from=abc&to=2026-01-01')).status).toBe(400);
    expect((await pageApi(page, 'GET', '/api/me/stats?from=2026-01-01')).status).toBe(400);
    expect((await pageApi(page, 'GET', '/api/me/stats?from=2026-01-01&to=2026-02-01')).status).toBe(200);
  });

  test('tracking and subscription pages render the server state', async ({ page }) => {
    await page.goto('/me/tracking');
    await expect(page.getByRole('heading', { name: 'מעקב גלופה' })).toBeVisible();
    await expect(page.getByText('מספר הזמנה')).toBeVisible();
    await page.goto('/me/subscription');
    await expect(page.getByText('היסטוריית תשלומים')).toBeVisible();
    await expect(page.getByText(/•••• \d{4}/)).toBeVisible();
  });

  test('QR plaque redirects to the card with source=plaque and is not cached', async ({ page }) => {
    const home = await pageApi(page, 'GET', '/api/me/home');
    const code = home.body.plaque.code as string;
    const t = Date.now();
    const r = await page.request.get(`/q/${code}`, { maxRedirects: 0 });
    expect(Date.now() - t).toBeLessThan(1500);
    expect(r.status()).toBe(302);
    expect(r.headers().location).toMatch(/\/c\/.+src=plaque/);
    expect(r.headers()['cache-control'] ?? '').toMatch(/no-store|no-cache|private|max-age=0/);
  });

  test('advertiser cannot reach staff, host or other advertisers data', async ({ page }) => {
    expect((await pageApi(page, 'GET', '/api/admin/hosts')).status).toBeGreaterThanOrEqual(401);
    expect((await pageApi(page, 'GET', '/api/host/dashboard')).status).toBeGreaterThanOrEqual(401);
    expect((await pageApi(page, 'GET', '/api/installer/tasks')).status).toBeGreaterThanOrEqual(401);
  });
});
