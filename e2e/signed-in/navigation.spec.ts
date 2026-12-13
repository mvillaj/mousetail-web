import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

test('following a link replaces the page, and back brings the old one back', async ({ page }) => {
  await page.goto('/');
  const dashboard = page.getByRole('heading', { level: 1, name: /, E2E$/ });
  const shotLog = page.getByRole('heading', { level: 1, name: 'Shot log' });
  await expect(dashboard).toBeVisible();
  // Launch has nothing to fade from.
  await expect(page.locator('.main > .page')).toHaveCount(1);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Shot log' })
    .click();
  // The fade's timing is covered by App.test.tsx; here, that the old page leaves.
  await expect(page).toHaveURL(/\/shots$/);
  await expect(shotLog).toBeVisible();
  await expect(dashboard).toHaveCount(0);
  await expect(page.locator('.main > .page')).toHaveCount(1);

  await page.goBack();
  await expect(dashboard).toBeVisible();
  await expect(shotLog).toHaveCount(0);
  await expect(page.locator('.main > .page')).toHaveCount(1);
});

test('a phone tab lights up when tapped', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const tabs = page.locator('nav.tabbar');
  const shots = tabs.getByRole('link', { name: 'Shots' });
  await expect(tabs.getByRole('link', { name: 'Home' })).toHaveClass(/active/);

  await shots.click();
  await expect(shots).toHaveClass(/active/);
  await expect(tabs.getByRole('link', { name: 'Home' })).not.toHaveClass(/active/);
});

test('the phone tab bar folds to icons on the way down, and opens on the way back up', async ({
  page,
}) => {
  // Short enough that even an empty dashboard has room to scroll.
  await page.setViewportSize({ width: 390, height: 480 });
  await page.goto('/');
  const bar = page.locator('nav.tabbar');
  await expect(bar.getByRole('link', { name: 'Home' })).toHaveClass(/active/);
  await expect(bar).not.toHaveAttribute('data-minimized');
  const room = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );
  expect(room).toBeGreaterThan(300);

  await page.mouse.wheel(0, 300);
  await expect(bar).toHaveAttribute('data-minimized', 'true');
  // Folded labels still name the tabs.
  await expect(bar.getByRole('link', { name: 'Shots' })).toBeVisible();

  await page.mouse.wheel(0, -100);
  await expect(bar).not.toHaveAttribute('data-minimized');
});
