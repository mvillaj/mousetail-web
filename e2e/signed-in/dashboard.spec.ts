import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

test('a signed-in brewer lands on their dashboard', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /, E2E$/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Shot log' }).first()).toBeVisible();
});

test('getting started put the chosen grinder and machine on the bench', async ({ page }) => {
  await page.goto('/grinders');
  await expect(page.getByText('Opus 2').first()).toBeVisible();
  await page.goto('/machines');
  await expect(page.getByText(/ES1|Espresso Series 1/).first()).toBeVisible();
});

// /auth/me carries the bench, so /machines isn't requested; a slow load fills the shell's frame.
test('a slow reload fills in the shell and asks for the bench only once', async ({ page }) => {
  const machineCalls: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/machines') machineCalls.push(r.url());
  });
  await page.route('**/api/auth/me', async (route) => {
    await new Promise((r) => setTimeout(r, 1200));
    await route.continue();
  });

  await page.goto('/');
  // The toast stack keeps a status region of its own on every page, so name this one.
  await expect(page.getByRole('status').filter({ hasText: /^Loading$/ })).toHaveCount(1);
  await expect(page.getByText(/warming up/i)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: /, E2E$/ })).toBeVisible();
  expect(machineCalls).toEqual([]);
});

// A short loading page must not split spare height with the top bar and jump when cards land.
test('on a phone, the top bar and greeting hold still while the dashboard loads', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/shots**', async (route) => {
    await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });

  await page.goto('/');
  const heading = page.getByRole('heading', { level: 1, name: /, E2E$/ });
  await expect(heading).toBeVisible();
  const bar = page.locator('header.topbar');
  const before = { bar: await bar.boundingBox(), heading: await heading.boundingBox() };
  expect(before.bar?.y).toBe(0);

  await expect(page.getByRole('heading', { name: 'Recent shots' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Dial-in progress' })).not.toHaveAttribute(
    'aria-busy',
    'true',
  );
  expect((await bar.boundingBox())?.y).toBe(0);
  expect(Math.abs((await heading.boundingBox())!.y - before.heading!.y)).toBeLessThan(2);
});

test('a recent shot on the dashboard opens its own page', async ({ page }) => {
  await page.goto('/log');
  await page.getByLabel('Time (s)').fill('27');
  await page.getByLabel('Yield (g)').fill('36');
  await page.getByRole('button', { name: 'Log shot' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shot logged' })).toBeVisible();

  await page.goto('/');
  const recent = page.locator('.recent-table');
  await expect(recent.getByRole('rowheader', { name: 'Today' }).first()).toBeVisible();
  await recent.locator('tr.clickable').first().click();
  await expect(page).toHaveURL(/\/shots\/[^/]+$/);
});
