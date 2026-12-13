import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { STATE } from './helpers';

// QA 09: accessibility is checked twice – while the screen is still loading (skeletons) and after it settled – and
// with reduced motion the app runs no animations. Serious and critical issues fail.
const axe = async (page: Page, when: string) => {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${when} ${v.id}: ${v.nodes[0]?.target.join(' ')}`);
};

/** Opens a page with its data request held back, checks the loading state, then releases it and checks again. */
async function loadingThenSettled(page: Page, path: string, api: RegExp, loadingName: RegExp) {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(api, async (route) => { await held; await route.continue(); });
  await page.goto(path);
  const status = page.getByRole('status').filter({ hasText: loadingName });
  await expect(status).toBeAttached();
  await expect(status).toHaveAttribute('aria-busy', 'true');
  const during = await axe(page, 'loading');
  release();
  await expect(status).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  const after = await axe(page, 'settled');
  expect([...during, ...after]).toEqual([]);
}

test.describe('control center', () => {
  test.use({ storageState: STATE.admin });
  test('dashboard: loading skeleton and settled screen', async ({ page }) => loadingThenSettled(page, '/admin', /\/api\/admin\/dashboard/, /טוען את לוח הבקרה/));
  test('gallery: loading skeleton and settled screen', async ({ page }) => loadingThenSettled(page, '/admin/gallery', /\/api\/admin\/cards\?/, /טוען כרטיסים/));
});

test.describe('advertiser', () => {
  test.use({ storageState: STATE.plus });
  test('/me: loading skeleton and settled screen', async ({ page }) => loadingThenSettled(page, '/me', /\/api\/me\/home/, /טוען/));
  test('/me while its entrance animations are still running (transient contrast, QA 09)', async ({ page }) => {
    await page.goto('/me');
    await page.getByRole('status').filter({ hasText: /טוען/ }).waitFor({ state: 'detached' }).catch(() => undefined);
    await expect(page.locator('main h1, main h2').first()).toBeVisible();
    const out: string[] = [];
    for (let i = 0; i < 4; i++) { out.push(...(await axe(page, `t${i}`))); await page.waitForTimeout(120); }
    expect(out).toEqual([]);
  });
  test('/me with reduced motion runs no animations and passes axe at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/me');
    await expect(page.locator('main')).toBeVisible();
    const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getComputedTiming().duration) > 1).length);
    expect(running).toBe(0);
    expect(await axe(page, 'reduced-motion')).toEqual([]);
  });
});
