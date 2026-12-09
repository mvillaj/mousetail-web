import { createClerkClient } from '@clerk/backend';
import { clerk, setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

// A throwaway user and session: deleting the shared E2E user would break every other spec.
test.use({ storageState: { cookies: [], origins: [] } });

const backend = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY ?? '' });

test('deleting the account removes the Clerk user and returns to the landing page', async ({
  page,
}) => {
  const email = `delete-${Date.now().toString(36)}+clerk_test@example.com`;
  const created = await backend.users.createUser({
    emailAddress: [email],
    firstName: 'Delete',
    lastName: 'Me',
    skipPasswordRequirement: true,
  });

  try {
    await setupClerkTestingToken({ page });
    await page.goto('/');
    await clerk.signIn({ page, emailAddress: email });
    // A new user is sent to Getting started until it is done or skipped.
    await page.goto('/getting-started');
    await page.getByRole('button', { name: 'Skip for now' }).click();
    await page.goto('/account');

    const remove = page.getByRole('button', { name: 'Delete my account' });
    await expect(remove).toBeDisabled();
    await page.getByLabel('Type “delete” to confirm').fill('delete');
    await remove.click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Better espresso, shot by shot',
    );
    const { data } = await backend.users.getUserList({ emailAddress: [email] });
    expect(data).toHaveLength(0);
  } finally {
    await backend.users.deleteUser(created.id).catch(() => {
      // Already gone when the test passed.
    });
  }
});
