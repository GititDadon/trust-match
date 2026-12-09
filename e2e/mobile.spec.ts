import { expect, test } from '@playwright/test';
import { STATE } from './helpers';

test.describe('advertiser on a phone', () => {
  test.use({ storageState: STATE.plus });
  test('bottom navigation with "more", no horizontal scrolling', async ({ page }) => {
    for (const p of ['/me', '/me/card', '/me/stats', '/me/subscription', '/me/more', '/me/tracking']) {
      await page.goto(p);
      await expect(page.locator('main')).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, p).toBeLessThanOrEqual(1);
    }
    const nav = page.getByRole('navigation', { name: 'ניווט' });
    for (const l of ['ראשי', 'הכרטיס שלי', 'נתונים', 'מנוי', 'עוד']) await expect(nav.getByText(l, { exact: true })).toBeVisible();
    await nav.getByText('עוד').click();
    await expect(page.locator('main').getByText('מעקב גלופה')).toBeVisible();
    await expect(page.getByRole('button', { name: 'יציאה מהחשבון' })).toBeVisible();
  });
  test('card editor offers a phone preview', async ({ page }) => {
    await page.goto('/me/card');
    await page.getByRole('button', { name: 'תצוגה בנייד' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });
});

test.describe('host on a phone', () => {
  test.use({ storageState: STATE.host });
  test('read-only header and stats fit the screen', async ({ page }) => {
    await page.goto('/host');
    await expect(page.getByText('אזור אישי · צפייה בלבד')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});

test('registration landing fits a phone', async ({ page }) => {
  await page.goto('/register');
  await page.waitForURL(/\/register\/.+/);
  await expect(page.getByRole('button', { name: 'בואו נתחיל' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
