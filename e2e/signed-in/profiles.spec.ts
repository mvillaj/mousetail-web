import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

// The suite runs with no model key, so this checks the coffee start is offered
// and explains itself, without spending a real suggestion.
test('the new-profile picker offers a coffee start next to the factory ones', async ({ page }) => {
  await page.goto('/profiles');
  await page.getByRole('button', { name: 'New profile' }).click();

  const dialog = page.getByRole('dialog', { name: 'Start from' });
  await expect(dialog.getByRole('heading', { name: 'Designed for a coffee' })).toBeVisible();
  await expect(dialog.getByText(/ANTHROPIC_API_KEY/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Blank profile/ })).toBeVisible();
});

// Issue #56: a 1:5 profile from the machine could not be saved, because the
// ratio stopped at 4. The Fellow app runs 1:1 to 1:5 in half steps.
test('a profile saves at a 1:5 ratio, and the ratio moves in half steps', async ({ page }) => {
  await page.goto('/profiles/new');
  const ratio = page.getByLabel('Ratio (1:x)');
  await expect(ratio).toHaveAttribute('max', '5');
  await expect(ratio).toHaveAttribute('step', '0.5');

  await page.getByLabel('Name').fill('Long ratio e2e');
  await ratio.fill('5');
  const created = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/profiles',
  );
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const res = await created;
  expect(res.status(), await res.text()).toBeLessThan(300);

  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);
  await page.reload();
  await expect(page.getByLabel('Ratio (1:x)')).toHaveValue('5');
});

// Clearing a number field used to snap it to 0 and fight the next keystrokes.
test('the dose can be cleared and typed in again', async ({ page }) => {
  await page.goto('/profiles/new');
  const dose = page.getByLabel('Dose (g)');
  await dose.click();
  await dose.press('ControlOrMeta+a');
  await dose.press('Backspace');
  await expect(dose).toHaveValue('');
  await dose.pressSequentially('18.5');
  await expect(dose).toHaveValue('18.5');
  // A blank profile is 1:2.
  await expect(page.getByText('Yield 37 g')).toBeVisible();

  await dose.press('ControlOrMeta+a');
  await dose.press('Backspace');
  await page.getByLabel('Name').click();
  await expect(dose).toHaveValue('18.5');
});

test('a ratio typed past 1:5 comes back to 1:5', async ({ page }) => {
  await page.goto('/profiles/new');
  const ratio = page.getByLabel('Ratio (1:x)');
  await ratio.fill('8');
  await expect(ratio).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Name').click();
  await expect(ratio).toHaveValue('5');
  // Said in a toast, which shows wherever the page is scrolled.
  const toast = page
    .getByRole('region', { name: 'Notifications' })
    .getByRole('listitem')
    .filter({ hasText: 'Ratio set to 1:5' });
  await expect(toast).toContainText('1:8 is past what the ES1 takes.');
  await expect(toast).toBeInViewport();
  // And it is read out, through the live region that was there all along.
  await expect(page.getByRole('status').filter({ hasText: 'Ratio set to 1:5' })).toHaveCount(1);
  // A blank profile doses 18 g.
  await expect(page.getByText('Yield 90 g')).toBeVisible();
});

test('a ratio between the half steps is rounded, and says so', async ({ page }) => {
  await page.goto('/profiles/new');
  const ratio = page.getByLabel('Ratio (1:x)');
  await ratio.fill('2.3');
  await page.getByLabel('Name').click();
  await expect(ratio).toHaveValue('2.5');
  const toast = page.getByRole('region', { name: 'Notifications' }).getByRole('status');
  await expect(toast).toContainText('Ratio set to 1:2.5');
  await expect(toast).toContainText('1:2.3 falls between the steps the ES1 offers.');
});

// The Fellow app runs infusion and ramp-down steps to 120 s, and sets the
// transition between phases (smooth by default) and declining temperature (off
// by default) on the profile itself.
test('a profile saves a long ramp-down, fast transitions and declining temperature', async ({
  page,
}) => {
  await page.goto('/profiles/new');
  const transitions = page.getByRole('group', { name: 'Transitions' });
  await expect(transitions.getByRole('button', { name: 'Smooth' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByLabel('Name').fill('Long ramp e2e');
  const ramp = page.getByLabel('Ramp-down seconds');
  await expect(ramp).toHaveAttribute('max', '120');
  await ramp.fill('90');
  await transitions.getByRole('button', { name: 'Fast' }).click();
  const declining = page.getByRole('group', { name: 'Declining temperature' });
  await expect(declining.getByRole('button', { name: 'Off' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await declining.getByRole('button', { name: 'On' }).click();

  const created = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/profiles',
  );
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const res = await created;
  expect(res.status(), await res.text()).toBeLessThan(300);
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);

  await page.reload();
  await expect(page.getByLabel('Ramp-down seconds')).toHaveValue('90');
  await expect(
    page.getByRole('group', { name: 'Transitions' }).getByRole('button', { name: 'Fast' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('group', { name: 'Declining temperature' }).getByRole('button', { name: 'On' }),
  ).toHaveAttribute('aria-pressed', 'true');
});

// "Saved." used to stay up through later edits, and leaving dropped them
// without a word.
test('an edit after saving is marked unsaved, and leaving asks first', async ({ page }) => {
  await page.goto('/profiles/new');
  await page.getByLabel('Name').fill('Unsaved e2e');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeDisabled();

  await page
    .getByRole('group', { name: 'Transitions' })
    .getByRole('button', { name: 'Fast' })
    .click();
  await expect(page.getByText('Saved.')).toHaveCount(0);
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await expect(save).toBeEnabled();

  // Declined: the edit stays on screen.
  page.once('dialog', (d) => d.dismiss());
  await page.getByRole('link', { name: '← profiles' }).first().click();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);
  await expect(page.getByText('Unsaved changes')).toBeVisible();

  // Accepted: the link goes through.
  page.once('dialog', (d) => d.accept());
  await page.getByRole('link', { name: '← profiles' }).first().click();
  await expect(page).toHaveURL(/\/profiles$/);
});

test('the browser back button asks before leaving unsaved changes', async ({ page }) => {
  await page.goto('/profiles');
  await page.getByRole('button', { name: 'New profile' }).click();
  await page.getByRole('button', { name: /^Blank profile/ }).click();
  await page.getByLabel('Name').fill('Back button e2e');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  const here = page.url();

  await page.getByLabel('Pre-infusion seconds').fill('7');
  await expect(page.getByText('Unsaved changes')).toBeVisible();

  // Declined: back to the profile, edit and all.
  page.once('dialog', (d) => d.dismiss());
  await page.goBack();
  await expect(page).toHaveURL(here);
  await expect(page.getByLabel('Pre-infusion seconds')).toHaveValue('7');
  await expect(page.getByText('Unsaved changes')).toBeVisible();

  // Accepted: back goes through.
  page.once('dialog', (d) => d.accept());
  await page.goBack();
  await expect(page).toHaveURL(/\/profiles$/);
});

test('the phone tab bar asks before Log shot leaves unsaved changes', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/profiles/new');
  await page.getByLabel('Name').fill('Tab bar e2e');
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await save.click();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(save).toBeDisabled();
  await page.getByLabel('Pre-infusion seconds').fill('7');
  await expect(save).toBeEnabled();

  page.once('dialog', (d) => d.dismiss());
  await page.getByRole('link', { name: 'Log shot' }).click();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);
  await expect(page.getByLabel('Pre-infusion seconds')).toHaveValue('7');
});
