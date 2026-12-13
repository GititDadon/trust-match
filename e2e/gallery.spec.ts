import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { pageApi, STATE } from './helpers';

// QA 02 / 06 / 08: the gallery works on server pages, a non-public card has no share QR / copy anywhere in the control
// center, list and gallery refresh after a change, and locked actions have correct accessible names.
test.describe('cards gallery (control center)', () => {
  test.use({ storageState: STATE.admin });

  test('a disabled card: lock instead of share QR and copy in gallery and list, no QR request; republish restores', async ({ page }) => {
    await page.goto('/admin/gallery');
    const list = await pageApi(page, 'GET', '/api/admin/cards?visibility=public&pageSize=1');
    const card = list.body.rows[0];
    expect(card, 'a public demo card').toBeTruthy();
    expect((await pageApi(page, 'POST', `/api/admin/cards/${card.id}/status`, { status: 'INACTIVE', reason: 'בדיקת E2E' })).status).toBe(200);
    try {
      const qrRequests: string[] = [];
      page.on('request', (r) => { if (r.url().includes(`/api/admin/cards/${card.id}/qr`)) qrRequests.push(r.url()); });
      await page.goto(`/admin/gallery?q=${encodeURIComponent(card.businessName)}`);
      const tile = page.locator('li', { has: page.getByRole('heading', { name: card.businessName }) }).first();
      await expect(tile).toBeVisible();
      await expect(tile.getByRole('button', { name: `שיתוף נעול: הכרטיס של ${card.businessName} אינו מפורסם` })).toBeVisible();
      await expect(tile.getByRole('button', { name: `העתקת הקישור של ${card.businessName}` })).toHaveCount(0);
      await expect(tile.getByRole('link', { name: `תצוגת צוות של ${card.businessName}` })).toHaveAttribute('href', /\?preview=1$/);
      expect(qrRequests).toEqual([]);
      const axe = await new AxeBuilder({ page }).include('main').analyze();
      expect(axe.violations.filter((v) => ['label-content-name-mismatch', 'aria-prohibited-attr'].includes(v.id)).map((v) => v.id)).toEqual([]);
      // list view of the same screen and the cards list: no share for this card either
      await page.goto(`/admin/gallery?view=list&q=${encodeURIComponent(card.businessName)}`);
      await expect(page.getByRole('button', { name: `שיתוף נעול: הכרטיס של ${card.businessName} אינו מפורסם` })).toBeVisible();
      await page.goto(`/admin/cards?q=${encodeURIComponent(card.businessName)}`);
      await expect(page.getByRole('button', { name: `העתקה של הקישור לכרטיס ${card.businessName}` })).toHaveCount(0);
      await expect(page.getByText('לא לשיתוף').first()).toBeVisible();
      expect(qrRequests).toEqual([]);
      expect((await page.request.get(`/api/admin/cards/${card.id}/qr?format=png`)).status()).toBe(409);
    } finally {
      expect((await pageApi(page, 'POST', `/api/admin/cards/${card.id}/status`, { status: 'ACTIVE', reason: 'פרסום חוזר E2E' })).status).toBe(200);
    }
    expect((await page.request.get(`/api/admin/cards/${card.id}/qr?format=png`)).status()).toBe(200);
  });

  test('search runs on the server and a status change shows at once in the gallery (no stale cache)', async ({ page }) => {
    await page.goto('/admin/gallery');
    const all = await pageApi(page, 'GET', '/api/admin/cards?visibility=public&pageSize=1');
    const card = all.body.rows[0];
    const searchReq = page.waitForRequest((r) => r.url().includes('/api/admin/cards?') && r.url().includes('q='));
    await page.getByLabel('חיפוש בגלריה').fill(card.businessName);
    await searchReq;
    await expect(page).toHaveURL(/[?&]q=/);
    await expect(page.getByRole('heading', { name: card.businessName })).toBeVisible();
    await page.waitForFunction(() => !document.documentElement.matches(':active-view-transition'), null, { timeout: 5000 }).catch(() => undefined);
    await expect(page.getByText(/מתוך .* תואמים/)).toBeVisible();
    // change status in the card screen, then come back through the app (client-side navigation)
    await page.getByRole('link', { name: `עריכה של ${card.businessName}` }).first().click();
    await expect(page).toHaveURL(new RegExp(`/admin/cards/${card.id}`));
    await page.getByRole('button', { name: 'השבתה' }).click();
    await page.getByLabel('סיבת ההשבתה').fill('בדיקת רענון');
    await page.getByRole('dialog').getByRole('button', { name: 'השבתה' }).click();
    await expect(page.getByText('מושבת').first()).toBeVisible();
    await page.goBack();
    const tile = page.locator('li', { has: page.getByRole('heading', { name: card.businessName }) }).first();
    await expect(tile.getByText('מושבת')).toBeVisible();
    expect((await pageApi(page, 'POST', `/api/admin/cards/${card.id}/status`, { status: 'ACTIVE', reason: 'שחזור' })).status).toBe(200);
  });
});
