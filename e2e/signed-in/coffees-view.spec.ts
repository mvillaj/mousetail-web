import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

test('switch the shelf to a list, and find it a list on coming back', async ({ page }) => {
  // Unique per run, like coffees.spec.ts: the Clerk user outlives the database.
  const name = `E2E List ${Date.now()}`;
  await page.goto('/coffees');
  await page.getByRole('link', { name: 'Add coffee' }).click();
  const form = page.getByRole('form', { name: 'Add coffee' });
  await form.getByLabel('Coffee name').fill(name);
  await form.getByLabel('Roaster', { exact: true }).fill('E2E Roasters');
  await form.getByRole('button', { name: 'Add coffee' }).click();
  await expect(page).toHaveURL(/\/coffees\/(?!new$)[^/]+$/);

  await page.goto('/coffees');
  const views = page.getByRole('group', { name: 'Show coffees as' });
  await views.getByRole('button', { name: 'List view' }).click();
  await expect(views.getByRole('button', { name: 'List view' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const row = page.locator('.coffee-row', { has: page.getByRole('link', { name }) });
  await expect(row).toBeVisible();

  // Into the coffee and back, as someone browsing would.
  await row.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await page.goBack();
  await expect(row).toBeVisible();
  await expect(views.getByRole('button', { name: 'List view' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // And after a full load, from this device's storage.
  await page.reload();
  await expect(row).toBeVisible();

  // Back to cards, so later specs find the shelf they expect.
  await views.getByRole('button', { name: 'Card view' }).click();
  await expect(
    page.locator('.coffee-card', { has: page.getByRole('link', { name }) }),
  ).toBeVisible();
});
