import { expect, test } from '@playwright/test';
import { pageApi, STATE } from './helpers';

// QA 08: the public card on a phone – long names wrap without sideways scrolling, a card without a logo shows its
// profession icon, WhatsApp and call are above the fold, and the editor preview shows the same content as the page.
test.describe('public card on a phone', () => {
  test.use({ storageState: STATE.admin, viewport: { width: 375, height: 812 } });

  test('long business name, icon fallback, WhatsApp and call above the fold, parity with the editor preview', async ({ page, browser }) => {
    await page.goto('/admin/cards');
    const list = await pageApi(page, 'GET', '/api/admin/cards?visibility=public&pageSize=50');
    const row = list.body.rows.find((r: any) => r.hasWhatsapp && r.hasPhone);
    expect(row, 'a public demo card with WhatsApp and phone').toBeTruthy();
    const detail = await pageApi(page, 'GET', `/api/admin/cards/${row.id}`);
    const original = detail.body.data;
    const longName = 'סטודיו לעיצוב פנים, אדריכלות ותכנון מטבחים בהתאמה אישית לבתים פרטיים ולמשרדים בכל הארץ';
    expect((await pageApi(page, 'PUT', `/api/admin/cards/${row.id}`, { data: { ...original, businessName: longName } })).status).toBe(200);
    try {
      const anon = await browser.newContext({ viewport: { width: 375, height: 812 }, locale: 'he-IL' });
      const p = await anon.newPage();
      await p.goto(`/c/${row.slug}`);
      await expect(p.getByRole('heading', { level: 1 })).toHaveText(longName);
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(1);
      for (const name of [/WhatsApp/, /חיוג/]) {
        const box = await p.locator('.id .ctas a', { hasText: name }).boundingBox();
        expect(box, `${name} button`).toBeTruthy();
        expect(box!.y + box!.height, `${name} above the fold`).toBeLessThanOrEqual(812);
      }
      if (!detail.body.imageUrl) await expect(p.locator('.av.ic svg')).toBeVisible(); // no logo → profession icon
      // parity: what the editor preview shows is what the public page shows
      const pub = (await p.locator('main').innerText()).replace(/\s+/g, ' ');
      await page.goto(`/admin/cards/${row.id}`);
      await expect(page.getByRole('heading', { name: longName }).first()).toBeVisible();
      const prev = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
      for (const v of [longName, original.fullName, original.title, ...(original.services ?? [])].filter(Boolean)) {
        expect(pub, `public page shows "${v}"`).toContain(v);
        expect(prev, `editor preview shows "${v}"`).toContain(v);
      }
      await anon.close();
    } finally {
      expect((await pageApi(page, 'PUT', `/api/admin/cards/${row.id}`, { data: original })).status).toBe(200);
    }
  });
});
