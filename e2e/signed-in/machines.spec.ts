import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

// Ends with the ES1 as the default again: later specs need its profile studio.
test('add a machine, change the default from the menu, then remove it', async ({ page }) => {
  const name = `Machine e2e ${Date.now()}`;
  const es1Name = 'Fellow Espresso Series 1';
  const card = (machine: string) =>
    page.getByRole('article').filter({ has: page.getByRole('heading', { name: machine }) });
  const choose = async (machine: string, item: string) => {
    await page.getByRole('button', { name: `More for ${machine}` }).click();
    await page.getByRole('menuitem', { name: item }).click();
  };

  await page.goto('/machines');
  await page.getByRole('button', { name: 'Add machine' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a machine' });
  await dialog.getByRole('button', { name: 'Custom machine' }).click();
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByRole('button', { name: 'Add to my bench' }).click();
  await expect(card(name).getByText('No pressure profiling')).toBeVisible();

  await choose(name, 'Make default');
  await expect(card(name).getByText('Default machine')).toBeVisible();
  await expect(card(es1Name).getByText('Default machine')).toHaveCount(0);

  await choose(es1Name, 'Make default');
  await expect(card(es1Name).getByText('Default machine')).toBeVisible();

  page.once('dialog', (d) => void d.dismiss());
  await choose(name, 'Remove');
  await expect(card(name)).toBeVisible();

  page.once('dialog', (d) => void d.accept());
  await choose(name, 'Remove');
  await expect(card(name)).toHaveCount(0);
});
