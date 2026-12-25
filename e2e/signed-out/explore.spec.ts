import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

// The e2e database starts empty, so the shared library is stubbed.
const coffee = {
  id: 'cof_e2e_shared',
  ownerId: 'usr_someone',
  ownerName: 'someone',
  name: 'E2E Shared Ethiopia',
  roaster: 'E2E Roasters',
  origin: 'Ethiopia',
  region: null,
  producer: null,
  varietal: null,
  process: null,
  roastLevel: 'Light',
  altitudeMasl: null,
  roastDate: null,
  tastingNotes: [],
  url: null,
  notes: null,
  isPublic: true,
  clonedFromId: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  pinnedAt: null,
  finishedAt: null,
  bagOpenedAt: null,
  freezer: [],
  spareBags: [],
  photoUrl: null,
};

// As the server sends it to a visitor: no brew.link.
const profile = {
  id: 'prf_e2e_shared',
  userId: 'usr_someone',
  ownerName: 'someone',
  name: 'E2E Shared Bloom',
  description: null,
  isPublic: true,
  profile: {
    id: 'prf_e2e_shared',
    name: 'E2E Shared Bloom',
    doseG: 18,
    ratio: 2,
    brewTempC: 93,
    stages: [
      {
        id: 's1',
        kind: 'infusion',
        durationS: 22,
        pressureBar: 9,
        endPressureBar: 9,
        flowLimitMlS: 4.5,
      },
    ],
  },
  syncState: 'pushed',
  fellowProfileId: 'fp_e2e',
  shareLink: null,
  lastPushedAt: '2026-12-01T00:00:00.000Z',
  machineState: null,
  machineCheckedAt: null,
  origin: 'custom',
  sourceDeviceId: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

test('a visitor browses Explore from the landing page, read only', async ({ page }) => {
  await page.route('**/api/coffees/public*', (route) => route.fulfill({ json: [coffee] }));
  await page.route('**/api/profiles/public', (route) => route.fulfill({ json: [profile] }));

  await page.goto('/');
  await page.getByRole('link', { name: 'Explore' }).first().click();
  await expect(page).toHaveURL(/\/explore$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Explore' })).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Sign in' }),
  ).toBeVisible();

  const coffeeCard = page.locator('.coffee-card', { hasText: coffee.name });
  await expect(coffeeCard).toBeVisible();
  await expect(coffeeCard.getByRole('link')).toHaveCount(0);
  await expect(coffeeCard.getByRole('button', { name: 'Clone' })).toHaveCount(0);
  await expect(page.getByText(/to clone coffees onto your shelf/)).toBeVisible();

  await page.getByRole('button', { name: 'Profiles' }).click();
  const profileCard = page.locator('.profile-recipe', { hasText: profile.name });
  await expect(profileCard).toBeVisible();
  await expect(profileCard.getByRole('button')).toHaveCount(0);
  await expect(page.getByText(/to send profiles straight to your machine/)).toBeVisible();
});

test("a visitor reads a shared profile's page, with no way to change or send it", async ({
  page,
}) => {
  await page.route('**/api/profiles/public', (route) => route.fulfill({ json: [profile] }));
  await page.route(`**/api/profiles/${profile.id}`, (route) => route.fulfill({ json: profile }));

  await page.goto('/explore');
  await page.getByRole('button', { name: 'Profiles' }).click();
  await page.getByRole('link', { name: profile.name }).click();

  await expect(page).toHaveURL(new RegExp(`/explore/profiles/${profile.id}$`));
  await expect(page.getByRole('heading', { level: 1, name: profile.name })).toBeVisible();
  await expect(page.getByRole('table')).toContainText('Infusion');
  await expect(page.getByText(/to send it straight to your machine/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Get profile|Clone|Save|Send/ })).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);

  // Back, by the browser or by the page's own link, lands on Profiles again.
  const profilesTab = page.getByRole('button', { name: 'Profiles' });
  await page.goBack();
  await expect(profilesTab).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: profile.name }).click();
  await page.locator('.page-head').getByRole('link', { name: 'Explore' }).click();
  await expect(profilesTab).toHaveAttribute('aria-pressed', 'true');
});

test('the bar holds still between the landing page and Explore', async ({ page }) => {
  const where = async () => {
    const bar = page.locator('.site-bar');
    return {
      logo: await bar.locator('.brand-lockup').boundingBox(),
      signIn: await bar.getByRole('link', { name: 'Sign in' }).boundingBox(),
    };
  };
  await page.goto('/');
  const home = await where();
  await page
    .getByRole('navigation', { name: 'Site' })
    .getByRole('link', { name: /^Explore/ })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Explore' })).toBeVisible();
  expect(await where()).toEqual(home);
});

test("a coffee's own page stays for members", async ({ page }) => {
  await page.goto('/coffees/cof_e2e_shared');
  await expect(page).toHaveURL(/\/$/);
});
