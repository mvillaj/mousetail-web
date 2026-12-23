import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';
import { E2E_LAST_NAME } from '../constants';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

// Shared Clerk user: change only the last name (setup greets by first) and always put the known one back.
test('renaming on the account page reaches Clerk and the sidebar', async ({ page }) => {
  await page.goto('/account');
  await expect(page.getByRole('heading', { level: 1, name: 'My account' })).toBeVisible();

  const last = page.getByLabel('Last name');
  const save = page.getByRole('button', { name: /^(Save changes|Saved)$/ });
  const renamed = `Tester ${Date.now().toString(36)}`;

  try {
    await last.fill(renamed);
    await save.click();
    await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
    await expect(page.locator('.sidebar .account-name')).toContainText(renamed);

    // A fresh load reads it back from Clerk, not from the form's own state.
    await page.reload();
    await expect(page.getByLabel('Last name')).toHaveValue(renamed);
  } finally {
    await page.getByLabel('Last name').fill(E2E_LAST_NAME);
    if (await save.isEnabled()) {
      await save.click();
      await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
    }
  }
});

// Shared Clerk user: clear only the last name (setup greets by first) and always put the known one back.
test('a cleared name is saved to Clerk, not refilled from the old one', async ({ page }) => {
  await page.goto('/account');
  // The form seeds its names on first render; read them only once the page is up.
  await expect(page.getByRole('heading', { level: 1, name: 'My account' })).toBeVisible();
  const last = page.getByLabel('Last name');
  const save = page.getByRole('button', { name: /^(Save changes|Saved)$/ });
  const original = await last.inputValue();
  test.skip(original === '', 'The shared user has no last name to clear');

  try {
    await last.fill('');
    await save.click();
    await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();

    // A fresh load reads it back from Clerk: an empty name must stay empty.
    await page.reload();
    await expect(page.getByLabel('Last name')).toHaveValue('');
  } finally {
    await page.getByLabel('Last name').fill(E2E_LAST_NAME);
    if (await save.isEnabled()) {
      await save.click();
      await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
    }
  }
});

// Shared Clerk user: always put the username and real-name choice back.
test('a username set on the account page is kept and previewed as the public name', async ({
  page,
}) => {
  await page.goto('/account');
  const username = page.getByLabel('Username');
  const realName = page.getByLabel(/^Show my profile name/);
  const save = page.getByRole('button', { name: 'Save public identity' });
  const original = { username: await username.inputValue(), realName: await realName.isChecked() };
  const handle = `e2e_${Date.now().toString(36)}`;

  try {
    await username.fill(handle);
    await realName.setChecked(false);
    await save.click();
    await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();

    await page.reload();
    await expect(page.getByLabel('Username')).toHaveValue(handle);
    await expect(page.getByText(`Others see you as ${handle}`)).toBeVisible();
  } finally {
    await page.getByLabel('Username').fill(original.username);
    await page.getByLabel(/^Show my profile name/).setChecked(original.realName);
    if (await save.isEnabled()) {
      await save.click();
      await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
    }
  }
});

// Shared Clerk user: always put °F back, as the other specs read it.
test('choosing Celsius shows and saves temperatures in half degrees', async ({ page }) => {
  const choose = async (unit: '°F' | '°C') => {
    await page.goto('/account');
    const option = page.getByRole('button', { name: unit, exact: true });
    await expect(option).toBeVisible();
    // Already chosen, so a click would send nothing to wait for.
    if ((await option.getAttribute('aria-pressed')) === 'true') return;
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/auth/me/temp-unit'));
    await option.click();
    expect((await saved).ok()).toBe(true);
    await expect(option).toHaveAttribute('aria-pressed', 'true');
  };

  try {
    await choose('°C');
    await page.goto('/profiles/new');
    await page.getByLabel('Name').fill('Celsius e2e');
    await page.getByLabel('Temp (°C)').fill('92.5');
    await page.getByRole('button', { name: /^(Save|Saved)$/ }).click();
    await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();

    // A fresh load reads both the unit and the temperature back from the server.
    await page.reload();
    await expect(page.getByLabel('Temp (°C)')).toHaveValue('92.5');
  } finally {
    await choose('°F');
  }
  await page.goto('/profiles');
  await page.getByRole('link', { name: 'Celsius e2e' }).click();
  await expect(page.getByLabel('Temp (°F)')).toHaveValue('199');
});
