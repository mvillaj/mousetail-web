import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

// Shared Clerk user: always put the username and real-name choice back.
test('a published coffee is bylined with the username, not the real name', async ({ page }) => {
  const stamp = Date.now().toString(36);
  const handle = `e2e_${stamp}`;
  const coffee = `E2E Byline ${stamp}`;

  await page.goto('/account');
  const realNameBox = page.getByLabel(/^Show my profile name/);
  const original = {
    username: await page.getByLabel('Username').inputValue(),
    realName: await realNameBox.isChecked(),
  };
  const realName = /^Show my profile name, (.+), instead$/.exec(
    (await page.locator('label.checkbox', { has: realNameBox }).innerText()).trim(),
  )?.[1];
  const save = page.getByRole('button', { name: /^(Save public identity|Saved)$/ });

  try {
    await page.getByLabel('Username').fill(handle);
    await realNameBox.setChecked(false);
    await save.click();
    await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();

    await page.goto('/coffees');
    await page.getByRole('button', { name: 'Add coffee' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add coffee' });
    await dialog.getByLabel('Coffee name').fill(coffee);
    await dialog.getByLabel('Roaster').fill('E2E Roasters');
    await dialog.getByLabel(/Publish to the shared library/).check();
    await dialog.getByRole('button', { name: 'Add coffee' }).click();
    await expect(page).toHaveURL(/\/coffees\/[^/]+$/);

    await page.goto('/explore');
    const card = page.locator('.coffee-card', {
      has: page.getByRole('link', { name: coffee }),
    });
    await expect(card.getByText(`by ${handle}`)).toBeVisible();
    expect(realName, 'profile name read from the checkbox label').toBeTruthy();
    await expect(card).not.toContainText(realName ?? '');
  } finally {
    await page.goto('/account');
    await page.getByLabel('Username').fill(original.username);
    await page.getByLabel(/^Show my profile name/).setChecked(original.realName);
    if (await save.isEnabled()) {
      await save.click();
      await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
    }
  }
});

test('your own published coffee has no Clone, and Hide mine takes it out of the list', async ({
  page,
}) => {
  const coffee = `E2E Mine ${Date.now().toString(36)}`;
  await page.goto('/coffees');
  await page.getByRole('button', { name: 'Add coffee' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add coffee' });
  await dialog.getByLabel('Coffee name').fill(coffee);
  await dialog.getByLabel('Roaster').fill('E2E Roasters');
  await dialog.getByLabel(/Publish to the shared library/).check();
  await dialog.getByRole('button', { name: 'Add coffee' }).click();
  await expect(page).toHaveURL(/\/coffees\/[^/]+$/);

  await page.goto('/explore');
  const mine = page.getByRole('link', { name: coffee });
  const card = page.locator('.coffee-card', { has: mine });
  await expect(mine).toBeVisible();
  await expect(card.getByRole('button', { name: 'Clone' })).toHaveCount(0);

  const hideMine = page.getByRole('button', { name: 'Hide mine' });
  await hideMine.click();
  await expect(hideMine).toHaveAttribute('aria-pressed', 'true');
  await expect(mine).toHaveCount(0);

  await hideMine.click();
  await expect(mine).toBeVisible();
});

// The eye blinks when you press it, not when the Coffees tab comes back.
test('the Hide mine eye blinks on a press, not on returning from Profiles', async ({ page }) => {
  await page.goto('/explore');
  const hideMine = page.getByRole('button', { name: 'Hide mine' });
  const blinking = () =>
    hideMine.evaluate((el) =>
      el
        .getAnimations({ subtree: true })
        .some((a) => (a as CSSAnimation).animationName === 'eye-blink'),
    );

  await hideMine.click();
  expect(await blinking()).toBe(true);

  await page.getByRole('button', { name: 'Profiles' }).click();
  await page.getByRole('button', { name: 'Coffees' }).click();
  await expect(hideMine).toHaveAttribute('aria-pressed', 'true');
  expect(await blinking()).toBe(false);
});

// Someone else's shared profile, and Fellow's side, are stubbed: nothing reaches the real API.
const LINK = 'https://brew.link/p/e2eShare01/espresso';
const theirs = {
  id: 'prf_e2e_theirs',
  userId: 'usr_e2e_someone_else',
  ownerName: 'Someone Else',
  name: 'E2E Shared Bloom',
  description: null,
  isPublic: true,
  profile: {
    id: 'prf_e2e_theirs',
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
  shareLink: LINK,
  lastPushedAt: '2026-12-01T00:00:00.000Z',
  origin: 'custom',
  sourceDeviceId: 'FS_other',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

test("without the integration, Get profile shows a shared profile's brew.link and QR code", async ({
  page,
}) => {
  await page.route('**/api/profiles/public', (route) => route.fulfill({ json: [theirs] }));
  await page.route('**/api/fellow/status', (route) =>
    route.fulfill({ json: { optedIn: false, connected: false, devices: [] } }),
  );
  await page.goto('/explore');
  await page.getByRole('button', { name: 'Profiles' }).click();
  const card = page.locator('.profile-recipe', {
    has: page.getByRole('link', { name: theirs.name }),
  });
  await card.getByRole('button', { name: 'Send to Fellow' }).click();

  const dialog = page.getByRole('dialog', { name: 'Get profile' });
  await expect(dialog.getByRole('link', { name: 'Open in Fellow app' })).toHaveAttribute(
    'href',
    LINK,
  );
  await expect(
    dialog.getByRole('img', { name: `QR code for ${theirs.name} in the Fellow app` }),
  ).toBeVisible();
});

test('with the integration, Get profile copies the profile and sends the copy', async ({
  page,
}) => {
  await page.route('**/api/profiles/public', (route) => route.fulfill({ json: [theirs] }));
  await page.route('**/api/fellow/status', (route) =>
    route.fulfill({
      json: {
        optedIn: true,
        connected: true,
        email: 'e2e@example.com',
        devices: [
          {
            id: 'FS_e2e',
            displayName: 'Kitchen ES1',
            model: 'Espresso Series 1',
            supportsEspressoProfiles: true,
          },
        ],
      },
    }),
  );
  await page.route('**/api/profiles/prf_e2e_theirs/clone', (route) =>
    route.fulfill({
      status: 201,
      json: { ...theirs, id: 'prf_e2e_copy', userId: 'me', isPublic: false, shareLink: null },
    }),
  );
  let pushed: unknown = null;
  await page.route('**/api/fellow/push/prf_e2e_copy', (route) => {
    pushed = route.request().postDataJSON();
    return route.fulfill({ json: { ok: true, message: `Pushed "${theirs.name}" to Fellow.` } });
  });

  await page.goto('/explore');
  await page.getByRole('button', { name: 'Profiles' }).click();
  const card = page.locator('.profile-recipe', {
    has: page.getByRole('link', { name: theirs.name }),
  });
  await card.getByRole('button', { name: 'Send to Fellow' }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/custom folder on Kitchen ES1/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(dialog.locator('.send-result')).toContainText(`Pushed "${theirs.name}" to Fellow.`);
  expect(pushed).toEqual({ deviceId: 'FS_e2e' });
  await expect(dialog.getByRole('link', { name: 'Open your copy' })).toHaveAttribute(
    'href',
    '/profiles/prf_e2e_copy',
  );
});

test("someone else's profile opens read only, with Get profile and Clone", async ({ page }) => {
  await page.route('**/api/profiles/public', (route) => route.fulfill({ json: [theirs] }));
  await page.route(`**/api/profiles/${theirs.id}`, (route) => route.fulfill({ json: theirs }));
  await page.route('**/api/fellow/status', (route) =>
    route.fulfill({ json: { optedIn: false, connected: false, devices: [] } }),
  );

  await page.goto('/explore');
  await page.getByRole('button', { name: 'Profiles' }).click();
  await page.getByRole('link', { name: theirs.name }).click();

  await expect(page).toHaveURL(new RegExp(`/explore/profiles/${theirs.id}$`));
  // Read from Explore, so the menu marks Explore, not your own profiles.
  await expect(page.locator('.sidebar .nav a.active')).toHaveText('Explore');
  // Explore fades out over the new page for a moment; it is inert while it does.
  const shown = page.locator('.main > .page:not([inert])');
  await expect(shown.getByRole('heading', { level: 1, name: theirs.name })).toBeVisible();
  await expect(shown.getByRole('button', { name: 'Get profile' })).toBeVisible();
  await expect(shown.getByRole('button', { name: 'Clone to my profiles' })).toBeVisible();
  // Not the editor: nothing to change, and no Save that the server would refuse.
  await expect(shown.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await expect(shown.getByRole('textbox')).toHaveCount(0);
});
