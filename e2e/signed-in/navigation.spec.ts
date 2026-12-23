import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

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
  await expect(page).toHaveURL(/\/shots$/);
  await expect(shotLog).toBeVisible();
  await expect(dashboard).toHaveCount(0);
  await expect(page.locator('.main > .page')).toHaveCount(1);

  await page.goBack();
  await expect(dashboard).toBeVisible();
  await expect(shotLog).toHaveCount(0);
  await expect(page.locator('.main > .page')).toHaveCount(1);
});

test('a new page fades in alone, at the top, with the menu standing still', async ({ page }) => {
  // Short, so the dashboard scrolls.
  await page.setViewportSize({ width: 1000, height: 400 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /, E2E$/ })).toBeVisible();
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
  );
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

  // What each change of page leaves on screen, and what is animating as the new one starts.
  await page.evaluate(() => {
    const seen = { most: 0, scroll: -1, fades: [] as unknown[], shell: 0 };
    (window as unknown as { seen: typeof seen }).seen = seen;
    const main = document.querySelector('.main')!;
    addEventListener('animationstart', (e) => {
      const el = e.target as Element;
      if (e.animationName !== 'arrive') return;
      const [fade] = el.getAnimations();
      const [from] = (fade.effect as KeyframeEffect).getKeyframes();
      seen.fades.push([el.className, fade.effect?.getTiming().duration, from.opacity]);
      seen.scroll = window.scrollY;
      seen.shell = main.getAnimations().length;
    });
    new MutationObserver(() => {
      seen.most = Math.max(seen.most, main.querySelectorAll(':scope > .page').length);
    }).observe(main, { childList: true });
  });
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Shot log' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shot log' })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { seen: unknown }).seen))
    .toEqual({ most: 1, scroll: 0, fades: [['page', 140, '0.8']], shell: 0 });
});

test('a dialog opened while its page fades in covers the bars', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/shots');
  await expect(page.getByRole('heading', { level: 1, name: 'Shot log' })).toBeVisible();
  // Held at its first frame: the fade is over too soon to open a dialog in.
  await page.evaluate(() => {
    const fades: Animation[] = [];
    (window as unknown as { fades: Animation[] }).fades = fades;
    addEventListener('animationstart', (e) => {
      if (e.animationName !== 'arrive') return;
      const [fade] = (e.target as Element).getAnimations();
      fade.pause();
      fades.push(fade);
    });
  });
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'My coffees' }).click();
  await expect(page.locator('.top-menu')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add coffee' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add coffee' });
  await expect(dialog).toBeVisible();
  expect(
    await page.evaluate(() => document.elementFromPoint(4, 4)?.closest('.overlay') != null),
  ).toBe(true);

  // Closing it, once the fade's time is up, does not play the fade again.
  await page.evaluate(() => {
    const [fade] = (window as unknown as { fades: Animation[] }).fades;
    fade.currentTime = 1000;
  });
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as unknown as { fades: Animation[] }).fades.length),
  ).toBe(1);
});

test('under reduced motion, a new page does not fade', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Shot log' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shot log' })).toBeVisible();
  await expect(page.locator('.main > .page')).toHaveCSS('animation-name', 'none');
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

// Each painted frame's page heading, and whether the menu over it is still open.
async function watchFrames(page: Page, panel: string) {
  await page.evaluate((selector) => {
    const frames: string[] = [];
    (window as unknown as { frames: string[] }).frames = frames;
    const frame = () => {
      const heading = document.querySelector('.main h1')?.textContent;
      const el = document.querySelector(selector);
      const state = !el
        ? 'gone'
        : el.matches('[data-closed], [data-closing] *')
          ? 'closing'
          : 'open';
      const seen = `${heading}: ${state}`;
      if (frames.at(-1) !== seen) frames.push(seen);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, panel);
  return () => page.evaluate(() => (window as unknown as { frames: string[] }).frames);
}

for (const [where, button, panel] of [
  ['a browser tab', 'Menu', '.top-menu'],
  ['the installed app', 'More', '.sheet'],
] as const) {
  test(`in ${where}, a slow page keeps the menu up, which then uncovers only that page`, async ({
    page,
  }) => {
    if (button === 'More') await asInstalledApp(page);
    await page.setViewportSize({ width: 390, height: 844 });
    let arrive = () => {};
    const held = new Promise<void>((done) => (arrive = done));
    await page.route(/pages\/Grinders/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/shots');
    await expect(page.getByRole('heading', { level: 1, name: 'Shot log' })).toBeVisible();
    await page.getByRole('button', { name: button, exact: true }).click();
    const link = page.locator(panel).locator('a[href="/grinders"]');
    await expect(link).toBeVisible();
    const frames = await watchFrames(page, panel);

    await link.click();
    await expect(link).toHaveAttribute('data-going', 'true');
    await expect(page.locator(panel)).toBeVisible();
    // An impatient second tap adds nothing to go back through.
    const entries = await page.evaluate(() => history.length);
    await link.click();
    expect(await page.evaluate(() => history.length)).toBe(entries);
    arrive();
    await expect(page.getByRole('heading', { level: 1, name: 'Grinders' })).toBeVisible();
    await expect(page.locator(panel)).toHaveCount(0);
    expect(await frames()).toEqual(['Shot log: open', 'Grinders: closing', 'Grinders: gone']);
  });

  test(`in ${where}, back during a slow load stops the wait, and the link works again`, async ({
    page,
  }) => {
    if (button === 'More') await asInstalledApp(page);
    await page.setViewportSize({ width: 390, height: 844 });
    let arrive = () => {};
    const held = new Promise<void>((done) => (arrive = done));
    await page.route(/pages\/Grinders/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/shots');
    await expect(page.getByRole('heading', { level: 1, name: 'Shot log' })).toBeVisible();
    await page.getByRole('button', { name: button, exact: true }).click();
    const link = page.locator(panel).locator('a[href="/grinders"]');
    await link.click();
    await expect(link).toHaveAttribute('data-going', 'true');

    await page.evaluate(() => history.back());
    await expect(page).toHaveURL(/\/shots$/);
    await expect(link).not.toHaveAttribute('data-going');
    await link.click();
    arrive();
    await expect(page.getByRole('heading', { level: 1, name: 'Grinders' })).toBeVisible();
    await expect(page.locator(panel)).toHaveCount(0);
  });
}

test.describe('by touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  for (const [where, button, panel] of [
    ['a browser tab', 'Menu', '.top-menu'],
    ['the installed app', 'More', '.sheet'],
  ] as const) {
    test(`in ${where}, a tap washes the row while pressed, then only its icon is coloured`, async ({
      page,
    }) => {
      if (button === 'More') await asInstalledApp(page);
      let arrive = () => {};
      const held = new Promise<void>((done) => (arrive = done));
      await page.route(/pages\/Grinders/, async (route) => {
        await held;
        await route.continue();
      });
      await page.goto('/shots');
      await expect(page.getByRole('heading', { level: 1, name: 'Shot log' })).toBeVisible();
      await page.getByRole('button', { name: button, exact: true }).tap();
      const link = page.locator(panel).locator('a[href="/grinders"]');
      await expect(link).toBeVisible();
      const css = (el: Locator, property: string) =>
        el.evaluate((e, name) => getComputedStyle(e).getPropertyValue(name), property);
      const icon = link.locator('.nav-icon');
      const rest = await css(link, 'background-color');
      const label = await css(link, 'color');
      const plainIcon = await css(icon, 'color');

      // A tap is over too soon to look at, so the press is held with the mouse.
      await link.hover();
      await page.mouse.down();
      await expect(link).not.toHaveCSS('background-color', rest);
      await page.mouse.up();

      await expect(link).toHaveAttribute('data-going', 'true');
      await expect(link).toHaveCSS('background-color', rest);
      await expect(link).toHaveCSS('color', label);
      await expect(icon).not.toHaveCSS('color', plainIcon);
      await expect(link.locator('.top-menu-dot')).toHaveCount(0);
      arrive();
      await expect(page.getByRole('heading', { level: 1, name: 'Grinders' })).toBeVisible();
      await expect(page.locator(panel)).toHaveCount(0);
    });
  }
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
