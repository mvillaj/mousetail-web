import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

test('a page you come back to arrives with what it showed, while it refreshes', async ({
  page,
}) => {
  const nav = page.getByRole('navigation', { name: 'Main' });
  await page.goto('/grinders');
  await expect(page.getByText('Opus 2').first()).toBeVisible();

  // From here the server is slow to say which grinders there are.
  let slowed = 0;
  await page.route('**/api/grinders', async (route) => {
    slowed += 1;
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });

  await nav.getByRole('link', { name: 'Dashboard' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /, E2E$/ })).toBeVisible();
  await nav.getByRole('link', { name: 'Grinders' }).click();

  // Well inside the slowed answer: this can only be the remembered one.
  await expect(page.getByText('Opus 2').first()).toBeVisible({ timeout: 1000 });
  // The refresh is asked for after the remembered list is drawn, so wait for it to go out.
  await expect.poll(() => slowed, { timeout: 2000 }).toBeGreaterThan(0);
});

// A save forgets every remembered answer, so the log has to be asked for again before it is opened.
test('the shot log is ready to go back to after a shot is edited', async ({ page }) => {
  await page.goto('/log');
  await page.getByLabel('Shot time (s)').fill('31');
  await page.getByLabel('Yield (g)').fill('38');
  await page.getByRole('button', { name: 'Log shot' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shot logged' })).toBeVisible();

  await page.goto('/shots');
  const rows = page.getByRole('row').filter({ has: page.getByRole('cell') });
  await rows.first().click();
  await page.getByRole('button', { name: 'More for this shot' }).click();
  await page.getByRole('menuitem', { name: 'Edit shot' }).click();
  await page.getByLabel('Shot time (s)').fill('27');
  const listed = page.waitForResponse('**/api/shots?limit=*');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('region', { name: 'The shot' })).toContainText('27s');
  await (await listed).finished();

  // From here the server is slow, so rows drawn now were already in hand.
  await page.route('**/api/shots?limit=*', async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  await page.getByRole('main').getByRole('link', { name: 'Shot log' }).click();
  await expect(rows.first()).toContainText('27s', { timeout: 1000 });
});

test('the dashboard is ready to go back to after a shot is logged', async ({ page }) => {
  await page.goto('/log');
  await page.getByLabel('Shot time (s)').fill('29');
  await page.getByLabel('Yield (g)').fill('37');
  const listed = page.waitForResponse('**/api/shots?limit=*');
  await page.getByRole('button', { name: 'Log shot' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shot logged' })).toBeVisible();
  await (await listed).finished();

  // From here the server is slow, so advice drawn now was already in hand.
  await page.route('**/api/shots?limit=*', async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Dashboard' })
    .click();
  const coach = page.getByRole('region', { name: 'What to change next' });
  await expect(coach).toContainText('29 s', { timeout: 1000 });
});
