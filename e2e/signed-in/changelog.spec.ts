import { readFileSync } from 'node:fs';
import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

// The e2e account is not the site owner; the owner's prefilled version is covered in Changelog.test.tsx.
test('the changelog names the running version, and only the owner can ask the server for it', async ({
  page,
}) => {
  await page.goto('/changelog');
  await expect(page.getByRole('heading', { level: 1, name: 'Changelog' })).toBeVisible();
  await expect(page.getByText(`Mousetail ${version}`, { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New entry' })).toHaveCount(0);

  const status = await page.evaluate(async () => {
    const token = await (
      window as unknown as { Clerk: { session: { getToken: () => Promise<string> } } }
    ).Clerk.session.getToken();
    const res = await fetch('/api/changelog/version', {
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.status;
  });
  expect(status).toBe(403);
});
