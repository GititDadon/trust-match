import { expect, test as setup } from '@playwright/test';
import { loginByPhone, loginStaff, PHONES, STATE } from './helpers';

// Signs each role in once through the real login screens and stores the session for the other tests
// (the OTP resend cooldown makes a fresh login per test slow by design).

setup('advertiser PLUS logs in with the 6-digit code boxes', async ({ page }) => {
  await loginByPhone(page, PHONES.plus);
  await page.waitForURL('**/me');
  await page.context().storageState({ path: STATE.plus });
});
setup('advertiser BASIC logs in', async ({ page }) => {
  await loginByPhone(page, PHONES.basic);
  await page.waitForURL('**/me');
  await page.context().storageState({ path: STATE.basic });
});
setup('host logs in', async ({ page }) => {
  await loginByPhone(page, PHONES.host);
  await page.waitForURL('**/host');
  await page.context().storageState({ path: STATE.host });
});
setup('admin logs in with password and 2FA', async ({ page }) => {
  await loginStaff(page, 'admin@demo.trustmatch.test');
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: STATE.admin });
});
setup('operations user logs in', async ({ page }) => {
  await loginStaff(page, 'ops@demo.trustmatch.test');
  await page.context().storageState({ path: STATE.ops });
});
setup('a wrong code is refused with a generic message', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('מספר טלפון נייד').fill(PHONES.pendingInstall);
  await page.getByRole('button', { name: 'שליחת קוד' }).click();
  await page.getByLabel('ספרה 1').fill('000000');
  await expect(page.getByText('הקוד שגוי או שפג תוקפו')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});
