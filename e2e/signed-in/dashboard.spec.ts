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

// Placeholders that hold too little room push the page down as each answer lands.
for (const { screen, width, height } of [
  { screen: 'a phone', width: 390, height: 844 },
  { screen: 'a tablet', width: 820, height: 1180 },
  { screen: 'a small laptop', width: 1180, height: 820 },
  { screen: 'a desktop', width: 1440, height: 900 },
]) {
  test(`on ${screen}, the cards land where their placeholders were`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const hour = 3600_000;
    const shots = Array.from({ length: 8 }, (_, i) => ({
      id: `shot_${i}`,
      coffeeId: 'cof_1',
      coffeeName: 'Ethiopia Guji Hambela',
      brewedAt: new Date(Date.now() - i * 13 * hour).toISOString(),
      grindSetting: 4 + (i % 3) * 0.5,
      grindMicrons: null,
      doseG: 18,
      yieldG: 36,
      shotTimeS: i === 0 ? 17 : 28,
      rating: 4,
      tasteBalance: i === 0 ? -1 : 0,
      flavourNotes: [],
    }));
    const answers = {
      '/api/shots': shots,
      '/api/coffees': [{ id: 'cof_1', finishedAt: null, freezer: [], spareBags: [] }],
      '/api/shots/meta/stats': {
        total: 90,
        avgRating: 4,
        avgTimeS: 27.6,
        avgRatio: 2.1,
        goodShots: 50,
        activeDaysLast30: 10,
      },
    };
    // Each answer waits for its release, so every stage is on screen to measure.
    const release: Record<string, () => void> = {};
    for (const [path, json] of Object.entries(answers)) {
      const released = new Promise<void>((resolve) => (release[path] = resolve));
      await page.route(
        (url) => url.pathname === path,
        async (route) => {
          await released;
          await route.fulfill({ json });
        },
      );
    }
    const tops = async () => {
      const top = async (selector: string) =>
        (await page.locator(`main ${selector}`).boundingBox())?.y ?? NaN;
      return {
        dialIn: await top('.dialin-card'),
        totals: await top('.dash-summary'),
        recent: await top('.recent-shots'),
      };
    };
    const expectHeld = (now: Awaited<ReturnType<typeof tops>>, before: typeof now) => {
      for (const part of ['dialIn', 'totals', 'recent'] as const) {
        expect(Math.abs(now[part] - before[part]), `${part} moved`).toBeLessThan(2);
      }
    };

    await page.goto('/');
    await expect(page.locator('.shell:not(.shell-loading) .coach[aria-busy]')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const placeholders = await tops();

    release['/api/coffees']();
    release['/api/shots']();
    await expect(page.getByRole('region', { name: 'What to change next' })).toBeVisible();
    await expect(page.locator('.dash-summary.is-pending')).toBeVisible();
    expectHeld(await tops(), placeholders);

    release['/api/shots/meta/stats']();
    await expect(page.locator('.dash-summary:not(.is-pending)')).toBeVisible();
    expectHeld(await tops(), placeholders);
  });
}

test('in forced colours, the sample text in the placeholders stays hidden', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.route('**/api/shots**', () => {});
  await page.goto('/');
  const sample = page.locator('.shell:not(.shell-loading) .dash-summary .skeleton-text').first();
  await expect(sample).toBeVisible();
  await expect(sample).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
  await expect(sample).toHaveCSS('forced-color-adjust', 'none');
});
