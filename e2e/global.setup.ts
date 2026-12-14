import { createClerkClient } from '@clerk/backend';
import { clerkSetup } from '@clerk/testing/playwright';
import { E2E_EMAIL, E2E_FIRST_NAME, E2E_LAST_NAME, E2E_RUN_EMAIL_PREFIX } from './constants';

// Well past the e2e job's 20-minute timeout, so a sweep never deletes a live run's user.
const STALE_RUN_USER_MS = 2 * 60 * 60 * 1000;

export default async function globalSetup() {
  const secretKey = process.env.CLERK_SECRET_KEY ?? '';
  // This creates a user and writes as them: fine on a development instance, never on production.
  if (!secretKey.startsWith('sk_test_')) {
    throw new Error(
      'E2E tests need a Clerk development instance: CLERK_SECRET_KEY must be an sk_test_ key.',
    );
  }

  // Fetches a testing token so Clerk's bot protection lets the browser through.
  await clerkSetup();

  const clerk = createClerkClient({ secretKey });

  // Teardown deletes each run's user; a cancelled run skips it, so clear what earlier runs left.
  const stale = await clerk.users.getUserList({
    query: E2E_RUN_EMAIL_PREFIX,
    createdAtBefore: Date.now() - STALE_RUN_USER_MS,
    limit: 100,
  });
  for (const leftover of stale.data) {
    if (leftover.primaryEmailAddress?.emailAddress.startsWith(E2E_RUN_EMAIL_PREFIX)) {
      await clerk.users.deleteUser(leftover.id);
    }
  }

  // Ensure the test user exists so a fresh instance or CI needs no manual step; sign-in uses a ticket, not a password.
  const { data } = await clerk.users.getUserList({ emailAddress: [E2E_EMAIL] });
  const [user] = data;
  if (!user) {
    await clerk.users.createUser({
      emailAddress: [E2E_EMAIL],
      firstName: E2E_FIRST_NAME,
      lastName: E2E_LAST_NAME,
      skipPasswordRequirement: true,
    });
  } else if (user.firstName !== E2E_FIRST_NAME || user.lastName !== E2E_LAST_NAME) {
    // A local run cut short can leave the shared local user renamed.
    await clerk.users.updateUser(user.id, { firstName: E2E_FIRST_NAME, lastName: E2E_LAST_NAME });
  }
}
