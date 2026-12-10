import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

declare global {
  interface Window {
    __heroTops: number[];
  }
}

// Both forms are taller than this, so the centred card never re-centres and the hero stays put.
test.use({ viewport: { width: 1280, height: 720 } });

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

test('switching between sign in and create account keeps the page still', async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { name: /Sign in to/ })).toBeVisible();

  // Clerk swaps forms between frames, so record where the hero sits on every DOM change.
  await page.getByRole('link', { name: 'Mousetail home' }).evaluate((hero) => {
    window.__heroTops = [];
    new MutationObserver(() => window.__heroTops.push(hero.getBoundingClientRect().top)).observe(
      document.body,
      { childList: true, subtree: true },
    );
  });

  const toggle = page.getByRole('group', { name: 'Account' });
  await toggle.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/sign-up$/);
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();

  await toggle.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole('heading', { name: /Sign in to/ })).toBeVisible();

  const tops = await page.evaluate(() => window.__heroTops);
  expect(tops.length).toBeGreaterThan(0);
  expect(new Set(tops).size).toBe(1);
});
