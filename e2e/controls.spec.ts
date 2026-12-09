import { expect, test, type Page } from '@playwright/test';
import { STATE } from './helpers';

// Handover check: no visible control is "dead". Every enabled <button> must have a handler (click, mousedown or
// submit inside a form), every link must lead somewhere, and no screen may show placeholder text.
// React keeps the handlers on the element's props object, so this is read from the live DOM of every screen.
async function deadControls(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  return page.evaluate(() => {
    const dead: string[] = [];
    const propsOf = (el: Element) => {
      const k = Object.keys(el).find((x) => x.startsWith('__reactProps$'));
      return (k ? (el as any)[k] : {}) as Record<string, unknown>;
    };
    const visible = (el: Element) => { const r = (el as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    for (const b of Array.from(document.querySelectorAll('button'))) {
      if (!visible(b) || (b as HTMLButtonElement).disabled) continue;
      const p = propsOf(b);
      const submits = (b as HTMLButtonElement).type === 'submit' && !!b.closest('form');
      const handled = typeof p.onClick === 'function' || typeof p.onMouseDown === 'function' || typeof p.onPointerDown === 'function' || submits;
      if (!handled) dead.push(`button "${(b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 40)}"`);
    }
    for (const a of Array.from(document.querySelectorAll('a'))) {
      if (!visible(a)) continue;
      const href = a.getAttribute('href');
      if (!href || href === '#' || href.startsWith('javascript:')) {
        if (typeof propsOf(a).onClick !== 'function') dead.push(`link "${(a.textContent || '').trim().slice(0, 40)}"`);
      }
    }
    const text = document.body.innerText;
    for (const w of ['TODO', 'Lorem', 'undefined', 'NaN', '[object Object]', 'בקרוב יתווסף']) if (text.includes(w)) dead.push(`text "${w}"`);
    return dead;
  });
}

const ADMIN = ['/admin', '/admin/work', '/admin/work?tab=approvals', '/admin/hosts', '/admin/advertisers', '/admin/cards', '/admin/requests', '/admin/plaques', '/admin/inventory',
  '/admin/installations', '/admin/catalog', '/admin/finance', '/admin/finance?tab=failed', '/admin/finance?tab=documents', '/admin/payouts', '/admin/messages',
  '/admin/messages?tab=log', '/admin/messages?tab=bulk', '/admin/settings', '/admin/settings?tab=plans', '/admin/settings?tab=agreements', '/admin/users', '/admin/audit', '/admin/providers'];

test.describe('control center has no dead controls', () => {
  test.use({ storageState: STATE.admin });
  test('all screens, including detail pages', async ({ page }) => {
    test.setTimeout(120_000);
    const found: string[] = [];
    for (const p of ADMIN) for (const d of await deadControls(page, p)) found.push(`${p}: ${d}`);
    for (const list of ['/admin/hosts', '/admin/advertisers', '/admin/cards', '/admin/plaques', '/admin/catalog']) {
      await page.goto(list); await page.waitForLoadState('networkidle');
      const link = page.locator(`a[href^="${list}/"]`).first();
      if (await link.count()) await link.click();
      else if (list === '/admin/catalog') await page.getByRole('button', { name: /מאושר לייצור/ }).first().click();
      else await page.locator('tbody tr').first().click();
      await page.waitForURL(new RegExp(`${list}/.+`));
      const href = page.url().replace(/^https?:\/\/[^/]+/, '');
      for (const d of await deadControls(page, href)) found.push(`${href}: ${d}`);
    }
    expect(found).toEqual([]);
  });
});

test.describe('advertiser area has no dead controls', () => {
  test.use({ storageState: STATE.plus });
  test('all screens', async ({ page }) => {
    const found: string[] = [];
    for (const p of ['/me', '/me/card', '/me/tracking', '/me/stats', '/me/subscription', '/me/more']) for (const d of await deadControls(page, p)) found.push(`${p}: ${d}`);
    expect(found).toEqual([]);
  });
});

test.describe('host area has no dead controls', () => {
  test.use({ storageState: STATE.host });
  test('/host', async ({ page }) => expect(await deadControls(page, '/host')).toEqual([]));
});

test('public screens have no dead controls', async ({ page }) => {
  const found: string[] = [];
  for (const p of ['/', '/login', '/staff']) for (const d of await deadControls(page, p)) found.push(`${p}: ${d}`);
  await page.goto('/register'); await page.waitForURL(/\/register\/.+/);
  for (const d of await deadControls(page, page.url().replace(/^https?:\/\/[^/]+/, ''))) found.push(`register: ${d}`);
  expect(found).toEqual([]);
});
