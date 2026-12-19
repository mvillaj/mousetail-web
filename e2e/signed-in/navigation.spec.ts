import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test, type Page } from '@playwright/test';

// Playwright can't launch from a home screen, so the page is told it was.
async function asInstalledApp(page: Page) {
  await page.addInitScript(() => {
    const matchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const list = matchMedia(query);
      if (query === '(display-mode: standalone)') {
        Object.defineProperty(list, 'matches', { value: true });
      }
      return list;
    };
  });
}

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

test('a scrolled shelf fades out where it was, without its cards sliding', async ({ page }) => {
  const name = `E2E Still ${Date.now()}`;
  // Short, so one card is enough to scroll.
  await page.setViewportSize({ width: 390, height: 480 });
  await page.goto('/coffees');
  await page.getByRole('button', { name: 'Add coffee' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add coffee' });
  await dialog.getByLabel('Coffee name').fill(name);
  await dialog.getByLabel('Roaster').fill('E2E Roasters');
  await dialog.getByRole('button', { name: 'Add coffee' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();

  // Back to the shelf by a link, as a reader does: a new page, opened at the top.
  await page.locator('.main').getByRole('link', { name: 'My coffees' }).click();
  await expect(page.locator('.main > .page')).toHaveCount(1);
  const card = page.locator('.main article').filter({ hasText: name });
  await expect(card).toBeVisible();
  // At once: a wheel's smooth scroll would still be moving the window during the fade.
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
  );
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);

  // Where the card sits on screen after each painted frame of the fade.
  await page.evaluate((cardName) => {
    const tops: number[] = [];
    (window as unknown as { tops: number[] }).tops = tops;
    const sample = () => {
      const leaving = document.querySelector('.main > .page[inert]');
      const article = [...(leaving?.querySelectorAll('article') ?? [])].find((a) =>
        a.textContent?.includes(cardName),
      );
      if (article) tops.push(article.getBoundingClientRect().top);
    };
    // Until the leaving page goes, or about two seconds.
    let frames = 0;
    const frame = () => {
      setTimeout(sample, 0);
      const gone = tops.length > 0 && !document.querySelector('.main > .page[inert]');
      if (!gone && ++frames < 120) requestAnimationFrame(frame);
    };
    // Read as the click lands, before the page changes: the click itself may scroll the link into view.
    addEventListener(
      'click',
      () => {
        const article = [...document.querySelectorAll('.main article')].find((a) =>
          a.textContent?.includes(cardName),
        );
        (window as unknown as { before?: number }).before = article?.getBoundingClientRect().top;
        requestAnimationFrame(frame);
      },
      { once: true, capture: true },
    );
  }, name);

  await card.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.locator('.main > .page')).toHaveCount(1);
  const { before, tops } = await page.evaluate(() => {
    const w = window as unknown as { before?: number; tops: number[] };
    return { before: w.before, tops: w.tops };
  });
  expect(before).toBeDefined();
  expect(tops.length).toBeGreaterThan(3);
  for (const top of tops) expect(Math.abs(top - (before ?? 0))).toBeLessThan(2);
});

test('in a browser tab, the phone menu goes where it is told, and the wordmark goes home', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/shots');
  await expect(page.locator('nav.tabbar')).toHaveCount(0);
  await expect(page.locator('.tabbar').getByRole('link', { name: 'Log shot' })).toBeVisible();

  await page.getByRole('button', { name: 'Menu' }).click();
  const menu = page.getByRole('menu', { name: 'Menu' });
  // Out of reach past the open menu, so out of sight too.
  await expect(page.locator('.tab-log')).toHaveCSS('opacity', '0');
  await expect(menu.getByRole('menuitem', { name: 'Shot log' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await menu.getByRole('menuitem', { name: 'Grinders' }).click();
  await expect(page).toHaveURL(/\/grinders$/);
  await expect(menu).toBeHidden();
  await expect(page.locator('.tab-log')).toHaveCSS('opacity', '1');

  await page.locator('header.topbar').getByRole('link', { name: 'mousetail' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /, E2E$/ })).toBeVisible();

  // A click on the row's label, as a finger lands, opens Appearance.
  await page.getByRole('button', { name: 'Menu' }).click();
  await menu.getByRole('menuitem', { name: 'Appearance' }).click();
  await expect(page.getByRole('menu', { name: 'Appearance' })).toBeVisible();
});

test('the installed app keeps the tab bar, and a tab lights up when tapped', async ({ page }) => {
  await asInstalledApp(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const tabs = page.locator('nav.tabbar');
  await expect(page.getByRole('button', { name: 'Menu' })).toHaveCount(0);
  const shots = tabs.getByRole('link', { name: 'Shots' });
  await expect(tabs.getByRole('link', { name: 'Home' })).toHaveClass(/active/);

  await shots.click();
  await expect(shots).toHaveClass(/active/);
  await expect(tabs.getByRole('link', { name: 'Home' })).not.toHaveClass(/active/);
});

test('the phone tab bar folds to icons on the way down, and opens on the way back up', async ({
  page,
}) => {
  await asInstalledApp(page);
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
