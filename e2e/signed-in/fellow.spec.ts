import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

// Never gets as far as connecting: that would send credentials to Fellow's real
// API. The opt-in itself is entirely ours, so it is what this covers.
test('the Fellow integration stays off until the warning is accepted', async ({ page }) => {
  // A cold deep link on purpose: it used to land before the bench loaded, find
  // no /fellow route mounted, and bounce to the dashboard.
  await page.goto('/fellow');

  await expect(page.getByRole('heading', { name: /read before turning on/i })).toBeVisible();
  await expect(page.getByLabel('Fellow email')).toHaveCount(0);

  const enable = page.getByRole('button', { name: 'Turn on the Fellow integration' });
  await expect(enable).toBeDisabled();
  await page.getByRole('checkbox', { name: /at my own risk/i }).check();
  await enable.click();

  await expect(page.getByLabel('Fellow email')).toBeVisible();
  await expect(page.getByText('Experimental', { exact: true })).toBeVisible();

  // Off again, so the next run starts from the same place.
  await page.getByRole('button', { name: 'Turn off', exact: true }).click();
  await expect(page.getByRole('heading', { name: /read before turning on/i })).toBeVisible();
  await expect(page.getByLabel('Fellow email')).toHaveCount(0);
});

// Fellow's side is stubbed: the status as a connected account with one ES1, and
// that machine's profiles, so nothing here reaches Fellow's real API.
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

  await page.goto('/fellow');
  await page.getByRole('button', { name: 'Profiles on this machine' }).click();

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

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
