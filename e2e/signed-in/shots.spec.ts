import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

test("the grind setting is held to the default grinder's dial", async ({ page }) => {
  await page.goto('/log');

  // Getting started put the Opus 2 on the bench: a stepless 0-10 dial.
  const grind = page.getByRole('spinbutton', { name: 'Grind', exact: true });
  await grind.fill('12');
  await expect(page.getByText('Fellow Opus 2 goes from 0 to 10')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log shot' })).toBeDisabled();

  await grind.fill('1');
  await expect(page.getByText(/About 300 µm/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log shot' })).toBeEnabled();
});

test('a shot is logged on its own page, then the coach answers in place', async ({ page }) => {
  await page.goto('/shots');
  await page.getByRole('link', { name: 'Log a shot' }).click();
  await expect(page).toHaveURL(/\/log$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Log a shot' })).toBeVisible();

  // Pre-infusion is part of the shot time, so it isn't asked for.
  await expect(page.getByLabel(/pre-infusion/i)).toHaveCount(0);

  await page.getByLabel('Time (s)').fill('22');
  await page.getByLabel('Yield (g)').fill('36');
  await page.getByRole('radio', { name: 'Sour', exact: true }).click();
  await page.getByRole('button', { name: 'Log shot' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Shot logged' })).toBeVisible();
  const coach = page.getByRole('region', { name: 'What to change next' });
  await expect(coach.getByRole('heading', { name: /finer/ })).toBeVisible();

  // The next shot follows this one: the recipe carries over, time and yield are measured again.
  await coach.getByRole('button', { name: 'Log the next shot' }).click();
  await expect(page.getByLabel('Time (s)')).toHaveValue('');
  await expect(page.getByLabel('Yield (g)')).toHaveValue('');
  await expect(page.getByText(/What landed in the cup · last 36/)).toBeVisible();
  await expect(page.getByText(/Pre-infusion included · last 22/)).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Your last shot' })).toContainText(
    /The coach said grind \d+ steps? finer/,
  );

  await page.getByRole('link', { name: 'Shot log' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shot log' })).toBeVisible();
});
