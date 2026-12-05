import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

// Shared Clerk user: always put the username and real-name choice back.
test('a published coffee is bylined with the username, not the real name', async ({ page }) => {
  const stamp = Date.now().toString(36);
  const handle = `e2e_${stamp}`;
  const coffee = `E2E Byline ${stamp}`;

  await page.goto('/account');
  const realNameBox = page.getByLabel(/^Show my profile name/);
  const original = {
    username: await page.getByLabel('Username').inputValue(),
    realName: await realNameBox.isChecked(),
  };
  const realName = /^Show my profile name, (.+), instead$/.exec(
    (await page.locator('label.checkbox', { has: realNameBox }).innerText()).trim(),
  )?.[1];
  const save = page.getByRole('button', { name: 'Save public identity' });

  try {
    await page.getByLabel('Username').fill(handle);
    await realNameBox.setChecked(false);
    await save.click();
    await expect(page.getByText('Saved.')).toBeVisible();

    await page.goto('/coffees');
    await page.getByRole('button', { name: 'Add coffee' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add coffee' });
    await dialog.getByLabel('Coffee name').fill(coffee);
    await dialog.getByLabel('Roaster').fill('E2E Roasters');
    await dialog.getByLabel(/Publish to the shared library/).check();
    await dialog.getByRole('button', { name: 'Add coffee' }).click();
    await expect(page).toHaveURL(/\/coffees\/[^/]+$/);

    await page.goto('/explore');
    const card = page.locator('.coffee-card', {
      has: page.getByRole('link', { name: coffee }),
    });
    await expect(card.getByText(`by ${handle}`)).toBeVisible();
    expect(realName, 'profile name read from the checkbox label').toBeTruthy();
    await expect(card).not.toContainText(realName ?? '');
  } finally {
    await page.goto('/account');
    await page.getByLabel('Username').fill(original.username);
    await page.getByLabel(/^Show my profile name/).setChecked(original.realName);
    if (await save.isEnabled()) {
      await save.click();
      await expect(page.getByText('Saved.')).toBeVisible();
    }
  }
});
