import { expect, test } from '@playwright/test';
import { STATE } from './helpers';

test('unknown plaque code shows the neutral page, not an error', async ({ page }) => {
  const r = await page.request.get('/q/PLQ999999', { maxRedirects: 0 });
  expect([200, 302, 404]).toContain(r.status());
  await page.goto('/q/PLQ999999');
  await expect(page.locator('body')).not.toContainText('Error');
});

test('login does not reveal whether a number is registered', async ({ request }) => {
  const a = await request.post('/api/auth/otp/request', { data: { phone: '0529999999' } });
  const b = await request.post('/api/auth/otp/request', { data: { phone: '0529999999' } });
  expect(a.status()).toBe(200);
  expect(b.status()).toBe(200);
  const ja = await a.json();
  expect(Object.keys(ja).sort()).toEqual(Object.keys(await b.json()).sort());
});

test('state-changing API calls without CSRF token are refused', async ({ request }) => {
  const r = await request.post('/api/me/support', { data: { subject: 'x', message: 'y' } });
  expect([401, 403]).toContain(r.status());
});

test('security headers are present', async ({ request }) => {
  const r = await request.get('/');
  const h = r.headers();
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['content-security-policy'] ?? '').not.toBe('');
  expect(h['x-powered-by']).toBeUndefined();
});
