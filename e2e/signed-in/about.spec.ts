import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

test('the About page opens from the sidebar and gives the contact address', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('link', { name: 'About Mousetail' }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole('heading', { level: 1, name: 'About Mousetail' })).toBeVisible();
  await expect(page).toHaveTitle('About | Mousetail');
  await expect(page.getByRole('link', { name: 'hello@mousetail.app' })).toHaveAttribute(
    'href',
    'mailto:hello@mousetail.app',
  );
});
