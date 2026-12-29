import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

// Stops before connecting, which would send credentials to Fellow's real API.
test('the Fellow integration stays off until the warning is accepted', async ({ page }) => {
  // A cold deep link must wait for the bench before matching /fellow.
  await page.goto('/fellow');

  await expect(page.getByRole('heading', { name: /read before turning on/i })).toBeVisible();
  await expect(page.getByLabel('Fellow email')).toHaveCount(0);

  const enable = page.getByRole('button', { name: 'Turn on the Fellow integration' });
  await expect(enable).toBeDisabled();
  await page.getByRole('checkbox', { name: /at my own risk/i }).check();
  await enable.click();

  await expect(page.getByLabel('Fellow email')).toBeVisible();
  const note = page.getByRole('heading', { name: 'A note on Fellow integration' });
  await expect(note).toBeVisible();

  // Dismissed stays dismissed across a reload; opting in again on the next run brings it back.
  await page.getByRole('button', { name: 'Dismiss note' }).click();
  await expect(note).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('Fellow email')).toBeVisible();
  await expect(note).toHaveCount(0);
  await expect(page.getByText(/not affiliated with or endorsed by Fellow/)).toBeVisible();

  // Off again, so the next run starts from the same place.
  await page.getByRole('button', { name: 'Turn off', exact: true }).click();
  await expect(page.getByRole('heading', { name: /read before turning on/i })).toBeVisible();
  await expect(page.getByLabel('Fellow email')).toHaveCount(0);
});

// Fellow's side is stubbed, so nothing reaches the real API.
test("a machine's profiles open in a dialog, a tab per folder", async ({ page }) => {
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
  const profile = (remoteId: string, name: string, origin: string) => ({
    remoteId,
    name,
    origin,
    active: remoteId === 'r1',
    editable: origin !== 'factory',
    profile: {
      id: remoteId,
      name,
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
  });
  await page.route('**/api/fellow/devices/FS_e2e/profiles/parsed', (route) =>
    route.fulfill({
      json: [profile('r1', 'Morning lever', 'custom'), profile('r2', 'Classic', 'factory')],
    }),
  );

  const activated: unknown[] = [];
  await page.route('**/api/fellow/devices/FS_e2e/active-profile', async (route) => {
    activated.push(route.request().postDataJSON());
    await route.fulfill({ json: { activeProfileId: 'r2' } });
  });

  await page.goto('/fellow');
  const opener = page.getByRole('button', { name: 'Profiles on this machine' });
  await opener.click();

  const dialog = page.getByRole('dialog', { name: 'Profiles on Kitchen ES1' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('tab', { name: 'Yours (1)' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(dialog.getByRole('tabpanel')).toContainText('Morning lever');

  await dialog.getByRole('tab', { name: "Fellow's own (1)" }).click();
  await expect(dialog.getByRole('tabpanel')).toContainText('Classic');
  await expect(dialog.getByRole('tabpanel')).not.toContainText('Morning lever');

  // One of Fellow's own can be selected too, and the last active one gives up its tag.
  await dialog.getByRole('button', { name: 'Make active' }).click();
  await expect(dialog.getByRole('tabpanel').getByText('active', { exact: true })).toBeVisible();
  expect(activated).toEqual([{ profileId: 'r2' }]);
  await dialog.getByRole('tab', { name: 'Yours (1)' }).click();
  await expect(dialog.getByRole('button', { name: 'Make active' })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

// Fellow's side is stubbed, and held until the test lets it answer, so the sending step can be seen.
test('sending a profile walks one dialog from confirm to sent', async ({ page }) => {
  await page.route('**/api/fellow/status', (route) =>
    route.fulfill({ json: { optedIn: true, connected: true } }),
  );
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/api/fellow/push/*', async (route) => {
    await answered;
    await route.fulfill({ json: { ok: true, message: 'Sent to your ES1.', warnings: [] } });
  });

  await page.goto('/profiles/new');
  await page.getByLabel('Name').fill('Send e2e');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);

  await page.getByRole('button', { name: 'Send to Fellow' }).click();
  const confirm = page.getByRole('dialog', { name: 'Send to Fellow?' });
  await expect(confirm.getByText(/Adds “Send e2e” to your custom folder/)).toBeVisible();
  await confirm.getByRole('button', { name: 'Send', exact: true }).click();

  // Mid-send it can't be closed: no close button, and Escape does nothing.
  const sending = page.getByRole('dialog', { name: 'Sending…' });
  await expect(sending).toBeVisible();
  await expect(sending.getByRole('button', { name: 'Close' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(sending).toBeVisible();

  answer();
  const sent = page.getByRole('dialog', { name: 'Sent' });
  await expect(sent.getByText('Sent to your ES1.', { exact: true })).toBeVisible();
  await expect(sent.getByRole('button', { name: 'Done' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('with no Fellow account connected, the profile page stays put and Send leads to connecting one', async ({
  page,
}) => {
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/api/fellow/status', async (route) => {
    await answered;
    await route.fulfill({ json: { optedIn: true, connected: false, devices: [] } });
  });

  await page.goto('/profiles/new');
  const name = page.getByLabel('Name');
  await name.fill('Connect e2e');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);

  // The status lands after the form is on screen, and MUST NOT push it down.
  const before = await name.boundingBox();
  const send = page.getByRole('button', { name: 'Send to Fellow' });
  await expect(send).toHaveCount(0);
  answer();
  await expect(send).toBeEnabled();
  expect(await name.boundingBox()).toEqual(before);

  await send.click();
  const dialog = page.getByRole('dialog', { name: 'Connect your Fellow account' });
  await dialog.getByRole('link', { name: 'Connect Fellow' }).click();
  await expect(page).toHaveURL(/\/fellow$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

// Fellow's side is stubbed: the first push finds the machine copy changed, so nothing is sent until a side is chosen.
test('a profile changed in the Fellow app shows what changed before it is sent again', async ({
  page,
}) => {
  await page.route('**/api/fellow/status', (route) =>
    route.fulfill({ json: { optedIn: true, connected: true } }),
  );
  const pushes: unknown[] = [];
  await page.route('**/api/fellow/push/*', async (route) => {
    pushes.push(route.request().postDataJSON());
    if (pushes.length === 1) {
      await route.fulfill({
        status: 409,
        json: {
          ok: false,
          message: 'This profile was changed in the Fellow app since it was last synced.',
          error: 'This profile was changed in the Fellow app since it was last synced.',
          code: 'fellow_drifted',
          changes: [{ label: 'Temperature', was: '199 °F', now: '203 °F' }],
          warnings: [],
        },
      });
      return;
    }
    await route.fulfill({ json: { ok: true, message: 'Sent to your ES1.', warnings: [] } });
  });

  await page.goto('/profiles/new');
  await page.getByLabel('Name').fill('Drift e2e');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);

  await page.getByRole('button', { name: 'Send to Fellow' }).click();
  await page
    .getByRole('dialog', { name: 'Send to Fellow?' })
    .getByRole('button', { name: 'Send', exact: true })
    .click();

  const drift = page.getByRole('dialog', { name: 'Changed in Fellow' });
  await expect(drift.getByRole('row', { name: /Temperature/ })).toContainText('203 °F');

  await drift.getByRole('button', { name: 'Keep Mousetail and send' }).click();
  await expect(page.getByRole('dialog', { name: 'Sent' })).toBeVisible();
  expect(pushes[1]).toEqual({ overwrite: true });
});

// Fellow's side is stubbed, and the saved profile is shown as already sent so the Sync button has a copy to check.
async function openSentProfile(page: Page, name: string) {
  await page.route('**/api/fellow/status', (route) =>
    route.fulfill({ json: { optedIn: true, connected: true } }),
  );

  await page.goto('/profiles/new');
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);

  await page.route(/\/api\/profiles\/(?!new)[^/?]+$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({
      response: res,
      json: { ...body, origin: 'custom', fellowProfileId: 'fp_e2e', sourceDeviceId: 'FS_e2e' },
    });
  });
  await page.reload();
}

test('syncing with Fellow shows where the machine copy stands and can make it active, without sending', async ({
  page,
}) => {
  await page.route('**/api/fellow/check/*', (route) =>
    route.fulfill({
      json: {
        status: 'in_sync',
        deviceId: 'FS_e2e',
        fellowProfileId: 'fp_e2e',
        active: false,
      },
    }),
  );
  const activated: unknown[] = [];
  await page.route('**/api/fellow/devices/FS_e2e/active-profile', async (route) => {
    activated.push(route.request().postDataJSON());
    await route.fulfill({ json: { activeProfileId: 'fp_e2e' } });
  });
  const pushes: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/fellow/push/')) pushes.push(request.url());
  });

  await openSentProfile(page, 'Sync e2e');

  await page.getByRole('button', { name: 'Sync with Fellow' }).click();
  const dialog = page.getByRole('dialog', { name: 'In sync' });
  await expect(dialog.getByText(/matches the one on your machine/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Activate' }).click();
  await expect(dialog.getByRole('button', { name: 'Active', exact: true })).toBeVisible();
  expect(activated).toEqual([{ profileId: 'fp_e2e' }]);
  expect(pushes).toHaveLength(0);
});

// A profile sent before Mousetail kept a copy has nothing to compare, and Sync is the only way to send it.
test('a profile with no saved copy to compare can be sent from Sync', async ({ page }) => {
  await page.route('**/api/fellow/check/*', (route) =>
    route.fulfill({ json: { status: 'unknown' } }),
  );
  const pushes: string[] = [];
  await page.route('**/api/fellow/push/*', async (route) => {
    pushes.push(route.request().url());
    await route.fulfill({ json: { ok: true, message: 'Sent to your ES1.', warnings: [] } });
  });

  await openSentProfile(page, 'No copy e2e');

  await page.getByRole('button', { name: 'Sync with Fellow' }).click();
  const dialog = page.getByRole('dialog', { name: 'Not checked' });
  await expect(dialog.getByText(/replaces the version on your machine/)).toBeVisible();
  expect(pushes).toHaveLength(0);

  await dialog.getByRole('button', { name: 'Send to Fellow' }).click();
  await expect(page.getByRole('dialog', { name: 'Sent' })).toBeVisible();
  expect(pushes).toHaveLength(1);
});

test('a profile deleted in the Fellow app can be sent again from Sync', async ({ page }) => {
  await page.route('**/api/fellow/check/*', (route) => route.fulfill({ json: { status: 'gone' } }));
  const pushes: string[] = [];
  await page.route('**/api/fellow/push/*', async (route) => {
    pushes.push(route.request().url());
    await route.fulfill({ json: { ok: true, message: 'Sent to your ES1.', warnings: [] } });
  });

  await openSentProfile(page, 'Gone e2e');

  await page.getByRole('button', { name: 'Sync with Fellow' }).click();
  const dialog = page.getByRole('dialog', { name: 'Not on your machine' });
  await expect(dialog.getByText(/adds it again as a new profile/)).toBeVisible();
  expect(pushes).toHaveLength(0);

  await dialog.getByRole('button', { name: 'Send to Fellow' }).click();
  await expect(page.getByRole('dialog', { name: 'Sent' })).toBeVisible();
  expect(pushes).toHaveLength(1);
});
