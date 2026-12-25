import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

// One brew profile: the ES1's simple form asks for one before it shows the dial.
const PROFILE = {
  id: 'prf_e2e_motion',
  userId: 'usr_e2e',
  name: 'Classic',
  description: null,
  isPublic: false,
  syncState: 'local',
  fellowProfileId: null,
  shareLink: null,
  lastPushedAt: null,
  machineState: null,
  machineCheckedAt: null,
  origin: 'local',
  sourceDeviceId: null,
  createdAt: '2026-10-11T00:00:00Z',
  updatedAt: '2026-10-11T00:00:00Z',
  profile: {
    id: 'prf_e2e_motion',
    name: 'Classic',
    doseG: 18,
    ratio: 2,
    brewTempC: 93,
    stages: [
      {
        id: 's1',
        kind: 'preinfusion',
        durationS: 6,
        pressureBar: 3,
        endPressureBar: 3,
        flowLimitMlS: 3,
      },
      {
        id: 's2',
        kind: 'infusion',
        durationS: 24,
        pressureBar: 8,
        endPressureBar: 8,
        flowLimitMlS: 3,
      },
    ],
  },
};

// The shot log page, which has the grind dial and the stars.
async function openShotForm(page: Page) {
  await page.route('**/api/profiles', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: [PROFILE] }) : route.continue(),
  );
  await page.goto('/log');
  await expect(page.getByRole('spinbutton', { name: 'Grind', exact: true })).toBeVisible();
}

test('the grind dial rolls its digits, and is a plain input to type into', async ({ page }) => {
  await openShotForm(page);
  const input = page.getByRole('spinbutton', { name: 'Grind', exact: true });
  const rolling = page.locator('.grind-dial-rolling');

  await page.getByRole('button', { name: 'Raise the setting' }).click();
  await page.getByRole('button', { name: 'Raise the setting' }).click();
  const value = await input.inputValue();
  expect(value).not.toBe('');
  await expect(rolling).toBeVisible();
  await expect(rolling.locator('[data-digit]')).toHaveCount(value.replace(/\D/g, '').length);
  const shown = await rolling
    .locator('[data-digit]')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.digit).join(''));
  expect(shown).toBe(value.replace(/\D/g, ''));

  await input.focus();
  await expect(rolling).toBeHidden();
  await input.fill('3');
  await expect(input).toHaveValue('3');
});

test('raising the rating throws sparks from the star you clicked', async ({ page }) => {
  await openShotForm(page);
  const four = page.getByRole('button', { name: '4 stars' });
  // Sampled in the page: the sparks fade too fast to catch from here.
  const brightest = await four.evaluate(async (button: HTMLButtonElement) => {
    button.click();
    let opacity = 0;
    const end = performance.now() + 400;
    while (performance.now() < end) {
      await new Promise(requestAnimationFrame);
      const spark = button.querySelector('.rating-spark');
      if (spark) opacity = Math.max(opacity, Number(getComputedStyle(spark).opacity));
    }
    return opacity;
  });
  await expect(four).toHaveAttribute('aria-pressed', 'true');
  expect(brightest).toBeGreaterThan(0.5);
});

test('under reduced motion, rating throws no sparks', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openShotForm(page);
  const four = page.getByRole('button', { name: '4 stars' });
  await four.click();
  await expect(four).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.rating-spark')).toHaveCount(0);
});

test('in forced colours, the grind dial is the plain input, shown once', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openShotForm(page);
  await page.getByRole('button', { name: 'Raise the setting' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Grind', exact: true })).not.toHaveValue('');
  await expect(page.locator('.grind-dial-rolling')).toBeHidden();
});

test('without the motion engine, rating leaves nothing frozen', async ({ page }) => {
  // The engine's chunk never arrives (in dev it's /src/lib/motionFeatures.ts).
  await page.route('**/motionFeatures*', (route) => route.abort());
  await openShotForm(page);
  await expect(page.locator('html')).not.toHaveAttribute('data-motion', 'ready');

  const four = page.getByRole('button', { name: '4 stars' });
  await four.click();
  await expect(four).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.rating-spark')).toHaveCount(0);
});

test("a profile's own page draws its curve once it is scrolled to, and its card does not wait", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const me = page.waitForResponse('**/api/auth/me').then((res) => res.json());
  // Owned by whoever is signed in: anyone else is sent to its page under Explore.
  const mine = async () => ({ ...PROFILE, userId: (await me).id });
  await page.route('**/api/profiles', async (route) => route.fulfill({ json: [await mine()] }));
  await page.route(`**/api/profiles/${PROFILE.id}`, async (route) =>
    route.fulfill({ json: await mine() }),
  );
  const chart = page.getByRole('img', { name: 'Pressure profile' });
  const undrawn = () =>
    chart
      .locator('.chart-draw')
      .evaluate((line) => Number.parseFloat(getComputedStyle(line).strokeDashoffset));

  await page.goto('/profiles');
  await expect(chart).toBeVisible();
  await expect(chart).not.toHaveAttribute('data-draw');

  await page.goto(`/profiles/${PROFILE.id}`);
  await expect(chart).toHaveAttribute('data-draw', 'waiting');
  // Longer than the drawing takes, so a curve that didn't wait would be done.
  await page.waitForTimeout(1500);
  expect(await undrawn()).toBe(1);

  await chart.scrollIntoViewIfNeeded();
  await expect.poll(undrawn).toBe(0);

  // Editing reshapes the curve without drawing it again.
  const bar = page.getByLabel('Infusion bar', { exact: true });
  await bar.fill('7');
  await bar.blur();
  expect(await undrawn()).toBe(0);
});
