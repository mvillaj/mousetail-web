import { clerk, setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';
import { E2E_EMAIL } from '../constants';

// Its own session: signing out ends only the current one, keeping the saved session good.
test.use({ storageState: { cookies: [], origins: [] } });

test('signing out returns to the landing page without reloading', async ({ page }) => {
  await setupClerkTestingToken({ page });
  await page.addInitScript(() => localStorage.setItem('brewlab.sidebar', 'rail'));
  await page.goto('/');
  await clerk.signIn({ page, emailAddress: E2E_EMAIL });
  await page.goto('/shots');
  // As a rail, sign out is behind the initial.
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const signOut = page
    .getByRole('dialog', { name: 'Account' })
    .getByRole('button', { name: 'Sign out' });
  await expect(signOut).toBeVisible();

  let loads = 0;
  page.on('load', () => loads++);
  await signOut.click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'Better espresso, shot by shot',
  );
  // The guarded-against reload came a few hundred ms after the landing showed.
  await page.waitForTimeout(1500);
  expect(loads).toBe(0);
});
