import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test, type Page } from '@playwright/test';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const MAC_SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const HEADING = 'Mousetail, one tap away.';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

// Playwright's Chromium never makes the offer itself.
async function offerInstall(page: Page) {
  await page.evaluate(() => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: () => {
        document.documentElement.dataset.prompted = 'true';
        window.dispatchEvent(new Event('appinstalled'));
        return Promise.resolve({ outcome: 'accepted' });
      },
    });
    window.dispatchEvent(event);
  });
}

test.describe('in Safari on a Mac', () => {
  test.use({ userAgent: MAC_SAFARI });
  test('the sidebar explains how to install, and gives focus back', async ({ page }) => {
    await page.goto('/');
    const install = page.locator('.sidebar').getByRole('button', { name: 'Install Mousetail' });
    await install.click();
    const dialog = page.getByRole('dialog', { name: HEADING });
    await expect(dialog.getByRole('listitem')).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(install).toBeFocused();
  });
});

test('the browser’s own dialog is used when offered, and the action goes once installed', async ({
  page,
}) => {
  await page.goto('/');
  const install = page.locator('.sidebar').getByRole('button', { name: 'Install Mousetail' });
  await expect(page.getByRole('heading', { level: 1, name: /, E2E$/ })).toBeVisible();
  await expect(install).toHaveCount(0);
  await offerInstall(page);
  // Last in the menu, after Changelog.
  await expect(page.locator('.sidebar .nav-group').last().locator('a, button').last()).toHaveText(
    'Install Mousetail',
  );
  await expect(page.locator('html')).not.toHaveAttribute('data-prompted');
  // Its icon plays under the pointer, as the links' icons do.
  await install.hover();
  await expect(install.locator('svg')).toHaveAttribute('data-animating', 'true');
  await install.click();
  await expect(page.locator('html')).toHaveAttribute('data-prompted', 'true');
  await expect(page.getByRole('dialog', { name: HEADING })).toHaveCount(0);
  await expect(install).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: /, E2E$/ })).toBeVisible();
  await expect(install).toHaveCount(0);
});

test('used from the keyboard in the rail, it leaves focus and its name with the row above', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /, E2E$/ })).toBeVisible();
  await page.getByRole('button', { name: 'Collapse menu' }).click();
  await offerInstall(page);
  const changelog = page.locator('.sidebar').getByRole('link', { name: 'Changelog' });
  await changelog.focus();
  await page.keyboard.press('Tab');
  const label = page.locator('.rail-label');
  await expect(label).toHaveText('Install Mousetail');
  await page.keyboard.press('Enter');
  await expect(page.locator('.nav-install')).toHaveCount(0);
  await expect(changelog).toBeFocused();
  await expect(label).toHaveText('Changelog');
});

test.describe('in Safari on an iPhone', () => {
  test.use({ userAgent: IPHONE });
  test('the phone menu closes for the steps, and its button gets focus back', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const button = page.getByRole('button', { name: 'Menu', exact: true });
    await button.click();
    const menu = page.getByRole('menu', { name: 'Menu' });
    await menu.getByRole('menuitem', { name: 'Install Mousetail' }).click();
    await expect(menu).toHaveCount(0);
    const dialog = page.getByRole('dialog', { name: HEADING });
    await expect(dialog).toBeVisible();
    await expect(dialog).toBeFocused();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(page.locator('html')).toHaveCSS('overflow-y', 'visible');

    await button.press('Enter');
    await menu.getByRole('menuitem', { name: 'Install Mousetail' }).press('Enter');
    await expect(dialog).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
  });
});
