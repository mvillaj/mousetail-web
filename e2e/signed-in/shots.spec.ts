import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

test("the grind setting is held to the default grinder's dial", async ({ page }) => {
  await page.goto('/log');

  // Getting started put the Opus 2 on the bench: a stepless 0-10 dial.
  const grind = page.getByRole('textbox', { name: 'Grind', exact: true });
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

  await page.getByLabel('Shot time (s)').fill('22');
  await page.getByLabel('Yield (g)').fill('36');
  await page.getByRole('radio', { name: 'Sour', exact: true }).click();
  await page.getByRole('button', { name: 'Log shot' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Shot logged' })).toBeVisible();
  const coach = page.getByRole('region', { name: 'What to change next' });
  await expect(coach.getByRole('heading', { name: /finer/ })).toBeVisible();

  // A phone browser has no tab bar to leave by, so Done stays.
  const desktop = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(coach.getByRole('link', { name: 'Done' })).toBeVisible();
  if (desktop) await page.setViewportSize(desktop);

  // The next shot follows this one: the recipe carries over, time and yield are measured again.
  await coach.getByRole('button', { name: 'Log the next shot' }).click();
  await expect(page.getByLabel('Shot time (s)')).toHaveValue('');
  await expect(page.getByLabel('Yield (g)')).toHaveValue('');
  await expect(page.getByText(/What landed in the cup · last 36/)).toBeVisible();
  await expect(page.getByText(/including pre-infusion\. Last 22/)).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Your last shot' })).toContainText(
    /The coach said grind \d+ steps? finer/,
  );

  await page.getByRole('link', { name: 'Shot log' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shot log' })).toBeVisible();
});

test('a dose typed with a decimal comma is logged as typed', async ({ page }) => {
  await page.goto('/log');
  await page.getByLabel('Shot time (s)').fill('30');
  await page.getByLabel('Yield (g)').fill('36');
  const dose = page.getByLabel('Dose (g)');
  if (!(await dose.isVisible())) await page.getByText('Recipe', { exact: true }).click();
  // Key by key, since the browser drops a comma from a number field as it is typed.
  await dose.clear();
  await dose.pressSequentially('18,3');
  await expect(dose).toHaveValue('18,3');

  const logged = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url().endsWith('/api/shots'),
  );
  await page.getByRole('button', { name: 'Log shot' }).click();
  expect((await logged).postDataJSON()).toMatchObject({ doseG: 18.3 });
  await expect(page.getByRole('heading', { level: 1, name: 'Shot logged' })).toBeVisible();
});

test('a logged shot opens on its own page, can be corrected, and deleted', async ({ page }) => {
  await page.goto('/log');
  await page.getByLabel('Shot time (s)').fill('31');
  await page.getByLabel('Yield (g)').fill('38');
  await page.getByRole('button', { name: 'Log shot' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shot logged' })).toBeVisible();

  await page.goto('/shots');
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('cell') })
    .first()
    .click();
  await expect(page).toHaveURL(/\/shots\/[^/]+$/);
  const sheet = page.getByRole('region', { name: 'The shot' });
  await expect(sheet).toContainText('31s');
  await expect(page.getByRole('row')).toHaveCount(0);

  // Logging another like it weighs the yield again.
  await page.getByRole('link', { name: 'Log another like this' }).click();
  await expect(page.getByLabel('Yield (g)')).toHaveValue('');
  await page.goBack();

  await page.getByRole('button', { name: 'More for this shot' }).click();
  await page.getByRole('menuitem', { name: 'Edit shot' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Edit shot' })).toBeVisible();
  await expect(page.getByLabel('Yield (g)')).toHaveValue('38');
  await page.getByLabel('Shot time (s)').fill('29');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/shots\/[^/]+$/);
  await expect(sheet).toContainText('29s');

  await page.getByRole('button', { name: 'More for this shot' }).click();
  await page.getByRole('menuitem', { name: 'Delete shot' }).click();
  await page
    .getByRole('dialog', { name: 'Delete this shot?' })
    .getByRole('button', { name: 'Delete shot' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shot log' })).toBeVisible();
});
