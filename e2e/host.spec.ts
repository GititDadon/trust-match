import { expect, test } from '@playwright/test';
import { pageApi, STATE } from './helpers';

test.use({ storageState: STATE.host });
test('host portal is read-only and exposes only the restricted fields', async ({ page }) => {
  await page.goto('/host');
  await expect(page.getByText('אזור אישי · צפייה בלבד')).toBeVisible();
  await expect(page.getByText('גלופות פעילות')).toBeVisible();
  await expect(page.getByText('היסטוריית תשלומים')).toBeVisible();
  // no edit controls at all
  await expect(page.locator('main input, main textarea, main select')).toHaveCount(0);
  const r = await pageApi(page, 'GET', '/api/host/dashboard');
  expect(r.status).toBe(200);
  expect(Object.keys(r.body).sort()).toEqual(['accrued', 'activeSubscriptions', 'businessName', 'expectedIncomeThisMonth', 'installations', 'nextPaymentDate', 'payments', 'pendingInstallation', 'support']);
  const json = JSON.stringify(r.body);
  for (const forbidden of ['price', 'commission', 'phone":"+972', 'joinCode', 'JOIN-', 'advertiser', 'bank']) expect(json).not.toContain(forbidden);
  expect((await pageApi(page, 'GET', '/api/me/home')).status).toBeGreaterThanOrEqual(401);
  expect((await pageApi(page, 'GET', '/api/admin/advertisers')).status).toBeGreaterThanOrEqual(401);
});
