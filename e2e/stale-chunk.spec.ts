import { expect, test } from '@playwright/test';
import { STATE } from './helpers';

// QA 10/11 (white screen): a tab of the previous version asks for a chunk that no longer exists after an update.
// The server answers 404 (never index.html as JavaScript) and the app reloads itself once onto the new version.
test.describe('stale code chunk after an update', () => {
  test.use({ storageState: STATE.admin });

  test('a missing chunk gives a 404, not the page; the app recovers by reloading once instead of a white screen', async ({ page }) => {
    const r = await page.request.get('/assets/OldVersion-deadbeef.js');
    expect(r.status()).toBe(404);
    expect(r.headers()['content-type']).not.toContain('html');
    const html = await page.request.get('/admin');
    expect(html.headers()['cache-control']).toContain('no-cache');

    let failed = 0;
    // First request for the dashboard chunk fails like a deleted old-version file; later ones succeed.
    await page.route(/\/assets\/Dashboard-[^/]+\.js$/, (route) => (failed++ === 0 ? route.fulfill({ status: 404, body: 'Not found' }) : route.continue()));
    const loads: string[] = [];
    page.on('load', () => loads.push(page.url()));
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'לוח בקרה' })).toBeVisible({ timeout: 20_000 });
    expect(failed).toBeGreaterThanOrEqual(2); // failed once, then loaded after the automatic reload
    expect(loads.length).toBeGreaterThanOrEqual(2);
  });
});
