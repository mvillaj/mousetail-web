import { createClerkClient } from '@clerk/backend';
import { E2E_EMAIL, E2E_RUN_EMAIL_PREFIX } from './constants';

// Deletes this CI run's own user; the fixed local user is kept for the next local run.
export default async function globalTeardown() {
  if (!E2E_EMAIL.startsWith(E2E_RUN_EMAIL_PREFIX)) return;
  const clerk = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY ?? '' });
  const { data } = await clerk.users.getUserList({ emailAddress: [E2E_EMAIL] });
  for (const user of data) await clerk.users.deleteUser(user.id);
}
