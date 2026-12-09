import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { STATE } from './helpers';

// Automated WCAG 2.1 AA checks (axe-core) on the main screens of every audience. Serious and critical issues fail.
const check = async (page: import('@playwright/test').Page, path: string) => {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) e.g. ${v.nodes[0]?.target.join(' ')}`), path).toEqual([]);
};

test('public: login, registration landing', async ({ page }) => {
  await check(page, '/login');
  await page.goto('/register'); await page.waitForURL(/\/register\/.+/);
  await check(page, page.url().replace(/^https?:\/\/[^/]+/, ''));
});
test.describe('advertiser', () => {
  test.use({ storageState: STATE.plus });
  for (const p of ['/me', '/me/card', '/me/stats', '/me/subscription', '/me/tracking']) test(p, async ({ page }) => check(page, p));
});
test.describe('host', () => {
  test.use({ storageState: STATE.host });
  test('/host', async ({ page }) => check(page, '/host'));
});
test.describe('control center', () => {
  test.use({ storageState: STATE.admin });
  for (const p of ['/admin', '/admin/hosts', '/admin/advertisers', '/admin/cards', '/admin/finance', '/admin/work']) test(p, async ({ page }) => check(page, p));
});
