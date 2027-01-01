import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test, type Page } from '@playwright/test';
import { settled } from '../settled';

const NAME = 'What’s new in Mousetail';
const dialog = (page: Page) => page.getByRole('dialog', { name: NAME });
const toast = (page: Page) =>
  page.getByRole('listitem').filter({ hasText: /Something new is brewing|New in Mousetail/ });
const entry = (page: Page) => page.locator('.sidebar').getByRole('button', { name: /What’s new$/ });

// The run's account is brand new, so its joining date is moved back. It counts as told nothing until this page
// says it has been, so a retry starts as the first try did; from then on, the answer is the server's.
async function asReturningBrewer(page: Page) {
  let told = false;
  page.on('request', (request) => {
    if (request.url().endsWith('/announcement-presented')) told = true;
  });
  await page.route('**/api/auth/me', async (route) => {
    const response = await route.fetch();
    const me = (await response.json()) as object;
    const fresh = told ? {} : { lastSeenAnnouncement: null, lastPresentedAnnouncement: null };
    const json = { ...me, ...fresh, onboardedAt: '2026-01-01T00:00:00.000Z' };
    await route.fulfill({ response, json });
  });
}

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

// First: the one after it marks the announcement read on the account.
test('a new account is not announced to, but can open it from the menu', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /, E2E$/ })).toBeVisible();
  await expect(toast(page)).toHaveCount(0);
  await entry(page).click();
  await expect(dialog(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(entry(page)).toBeFocused();
});

test('a returning brewer is told once, and it stays unread until they open it', async ({
  page,
}) => {
  await asReturningBrewer(page);

  // Not over a form.
  await page.goto('/log');
  await expect(entry(page)).toHaveAccessibleName('Unread: What’s new');
  await expect(toast(page)).toHaveCount(0);

  const told = page.waitForResponse('**/api/auth/me/announcement-presented');
  await page.goto('/');
  await expect(toast(page)).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('body')).toBeFocused();
  expect((await told).status()).toBe(204);
  await toast(page).getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(toast(page)).toHaveCount(0);

  // From the account, not this page's memory: told already, still unread.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: /, E2E$/ })).toBeVisible();
  await expect(entry(page)).toHaveAccessibleName('Unread: What’s new');
  await expect(toast(page)).toHaveCount(0);

  const read = page.waitForResponse('**/api/auth/me/announcement-seen');
  await entry(page).click();
  expect((await read).status()).toBe(204);
  await dialog(page).getByRole('link', { name: 'Add a coffee' }).click();
  await expect(page).toHaveURL(/\/coffees\/new$/);
  await expect(dialog(page)).toHaveCount(0);

  await page.reload();
  await expect(entry(page)).toHaveAccessibleName('What’s new');
});

test('on a phone the toast sits at the bottom edge, moves nothing, and opens the dialog', async ({
  page,
}) => {
  await asReturningBrewer(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(toast(page)).toBeVisible();
  const heading = page.getByRole('heading', { level: 1 });
  // Not its width: headless Linux hides the scrollbar, yet the open dialog's scroll lock still reserves 15px for it.
  const place = async () => {
    const box = await heading.boundingBox();
    return box && { x: box.x, y: box.y, height: box.height };
  };
  await expect(heading).toBeVisible();
  await settled(page);
  const before = await place();
  expect(before).not.toBeNull();
  // Once its entrance has settled.
  await expect
    .poll(async () => {
      const card = await toast(page).boundingBox();
      return card && Math.round(844 - (card.y + card.height));
    })
    .toBe(16);
  expect((await toast(page).boundingBox())?.height).toBeLessThan(72);
  await toast(page)
    .getByRole('button', { name: /^New in Mousetail/ })
    .click();
  await expect(dialog(page)).toBeFocused();
  await expect(toast(page)).toHaveCount(0);
  expect(await place()).toEqual(before);
});

test('opened from the phone menu, it gives focus back to the menu’s button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/coffees');
  const button = page.getByRole('button', { name: 'Menu', exact: true });
  await button.click();
  await page.getByRole('menuitem', { name: 'About', exact: true }).click();
  await page.getByRole('menuitem', { name: 'What’s new' }).click();
  await expect(dialog(page)).toBeFocused();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Done' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(button).toBeFocused();
});
