import { devices, expect, test } from '@playwright/test';
import { pageApi, STATE } from './helpers';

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

test.describe('digital business card on a phone', () => {
  test.use({ storageState: STATE.plus });
  test('my card screen and the public card fit the phone; every action has a real target', async ({ page, browser }) => {
    await page.goto('/me/card');
    await expect(page.getByRole('heading', { name: 'כרטיס הביקור שלי' })).toBeVisible();
    await expect(page.getByTestId('card-url')).toContainText('/c/');
    let overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, '/me/card').toBeLessThanOrEqual(1);
    const slug = (await pageApi(page, 'GET', '/api/me/card')).body.card.slug as string;

    const visitor = await browser.newContext({ ...devices['Pixel 7'] }); // a stranger, no login
    const pp = await visitor.newPage();
    await pp.goto(`/c/${slug}`);
    await expect(pp.locator('h1')).toBeVisible();
    overflow = await pp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'public card').toBeLessThanOrEqual(1);
    for (const a of await pp.locator('a').all()) {
      const href = (await a.getAttribute('href')) ?? '';
      expect(href, await a.innerText()).toMatch(/^(https?:|tel:|mailto:|\/)/);
      const box = await a.boundingBox();
      if (box && (await a.isVisible())) expect(box.height, href).toBeGreaterThanOrEqual(24);
    }
    // no empty sections or blank values
    for (const t of await pp.locator('section, .row, li').allInnerTexts()) expect(t.trim().length).toBeGreaterThan(0);
    await visitor.close();
  });
});
