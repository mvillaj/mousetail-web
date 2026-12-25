import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

// Ends with the Opus 2 as the default again: other specs expect it on the bench.
test('add a grinder, calibrate it, make it stepless, change the default, then remove it', async ({
  page,
}) => {
  const name = `Grinder e2e ${Date.now()}`;
  const opusName = 'Fellow Opus 2';
  const card = (grinder: string) =>
    page.getByRole('article').filter({ has: page.getByRole('heading', { name: grinder }) });
  const choose = async (grinder: string, item: string) => {
    await page.getByRole('button', { name: `More for ${grinder}` }).click();
    await page.getByRole('menuitem', { name: item }).click();
  };

  await page.goto('/grinders');
  await page.getByRole('button', { name: 'Add grinder' }).click();
  const adding = page.getByRole('dialog', { name: 'Add a grinder' });
  await adding.getByRole('button', { name: 'Custom grinder' }).click();
  await adding.getByLabel('Name').fill(name);
  await adding.getByRole('button', { name: 'Conical' }).click();
  await adding.getByRole('button', { name: 'Add to my shelf' }).click();
  await expect(card(name).getByText('Estimated', { exact: true })).toBeVisible();
  await expect(card(name).getByText(/^conical burrs/)).toBeVisible();

  await card(name).getByRole('button', { name: 'Calibrate' }).click();
  await page.getByRole('button', { name: 'Save calibration' }).click();
  await expect(card(name).getByText('Measured', { exact: true })).toBeVisible();

  // Switching the dial keeps the calibration.
  await choose(name, 'Edit');
  const editing = page.getByRole('dialog', { name: `Edit ${name}` });
  await editing.getByRole('button', { name: 'Stepless' }).click();
  await editing.getByLabel('Max').fill('85');
  await editing.getByRole('button', { name: 'Save changes' }).click();
  await expect(editing).toHaveCount(0);
  await expect(card(name).getByText('conical burrs · 0–85 clicks')).toBeVisible();
  await expect(card(name).getByText('Measured', { exact: true })).toBeVisible();

  await choose(name, 'Make default');
  await expect(card(name).getByText('Default grinder')).toBeVisible();
  await expect(card(opusName).getByText('Default grinder')).toHaveCount(0);

  await choose(opusName, 'Make default');
  await expect(card(opusName).getByText('Default grinder')).toBeVisible();

  page.once('dialog', (d) => void d.accept());
  await choose(name, 'Remove');
  await expect(card(name)).toHaveCount(0);
});
