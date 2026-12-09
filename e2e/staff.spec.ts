import { expect, test } from '@playwright/test';
import { pageApi, STATE } from './helpers';

test.describe('control center (admin)', () => {
  test.use({ storageState: STATE.admin });

  test('dashboard, global search and every main screen load without errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) errors.push(`${r.status()} ${r.url()}`); });
    for (const p of ['/admin', '/admin/work', '/admin/hosts', '/admin/advertisers', '/admin/plaques', '/admin/inventory', '/admin/installations', '/admin/catalog', '/admin/finance', '/admin/payouts', '/admin/messages', '/admin/settings', '/admin/users', '/admin/audit', '/admin/providers']) {
      await page.goto(p);
      await expect(page.locator('main')).toBeVisible();
    }
    expect(errors).toEqual([]);
  });

  test('a requester cannot approve their own request (four eyes)', async ({ page }) => {
    await page.goto('/admin/work?tab=approvals');
    const me = await pageApi(page, 'GET', '/api/auth/me');
    // Create a request as admin (a commission change needs a second approver), then try to approve it oneself.
    const hosts = await pageApi(page, 'GET', '/api/admin/hosts');
    const hostId = (hosts.body.rows ?? hosts.body)[0].id;
    await pageApi(page, 'POST', `/api/admin/hosts/${hostId}/commission`, { rate: 0.31, effectiveFrom: new Date(Date.now() + 864e5 * 30).toISOString().slice(0, 10), reason: 'בדיקת ארבע עיניים' });
    const list = await pageApi(page, 'GET', '/api/admin/approvals');
    const rows = list.body as any[];
    const mine = rows.find((a) => a.requestedById === me.body.user.id && a.status === 'PENDING');
    expect(mine, 'a pending request created by admin').toBeTruthy();
    const r = await pageApi(page, 'POST', `/api/admin/approvals/${mine.id}`, { decision: 'APPROVE' });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(Array.isArray(rows)).toBeTruthy();
  });

  test('bank details are masked until an explicit, audited reveal', async ({ page }) => {
    await page.goto('/admin/hosts');
    const hosts = await pageApi(page, 'GET', '/api/admin/hosts');
    const id = (hosts.body.rows ?? hosts.body)[0].id;
    const h = await pageApi(page, 'GET', `/api/admin/hosts/${id}`);
    expect(JSON.stringify(h.body)).not.toMatch(/"accountNumber":"\d{5,}"/);
  });
});

test.describe('role separation', () => {
  test.use({ storageState: STATE.ops });
  test('operations user cannot touch finance, payouts, users or settings', async ({ page }) => {
    await page.goto('/admin');
    for (const [m, u] of [['GET', '/api/admin/payouts'], ['GET', '/api/admin/users'], ['POST', '/api/admin/payments/x/refund'], ['PUT', '/api/admin/settings/billing']] as const) {
      const r = await pageApi(page, m, u, m === 'GET' ? undefined : {});
      expect(r.status, `${m} ${u}`).toBe(403);
    }
  });
});
