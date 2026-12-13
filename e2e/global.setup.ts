import { createClerkClient } from '@clerk/backend';
import { clerkSetup } from '@clerk/testing/playwright';
import { E2E_EMAIL, E2E_FIRST_NAME, E2E_LAST_NAME } from './constants';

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

  // Ensure the test user exists so a fresh instance or CI needs no manual step; sign-in uses a ticket, not a password.
  const clerk = createClerkClient({ secretKey });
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
    // CI runs share this user, so a run cut short or overlapping another can leave it renamed.
    await clerk.users.updateUser(user.id, { firstName: E2E_FIRST_NAME, lastName: E2E_LAST_NAME });
  }
}
