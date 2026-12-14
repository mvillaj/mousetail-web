// Saved sign-in session, written by auth.setup.ts and loaded by signed-in specs.
export const AUTH_FILE = 'e2e/.auth/user.json';

// Each CI run gets its own user: runs on different refs overlap, and specs rename the user.
export const E2E_RUN_EMAIL_PREFIX = 'e2e-run-';
const runId = process.env.GITHUB_RUN_ID;
const runEmail = runId
  ? `${E2E_RUN_EMAIL_PREFIX}${runId}-${process.env.GITHUB_RUN_ATTEMPT ?? '1'}+clerk_test@example.com`
  : undefined;

// `+clerk_test` marks a development-instance test identity, so it never receives real mail.
export const E2E_EMAIL =
  process.env.E2E_CLERK_USER_EMAIL ?? runEmail ?? 'e2e+clerk_test@example.com';

// The shared user's name. Setup puts it back every run, and specs that rename it restore these, never what they read.
export const E2E_FIRST_NAME = 'E2E';
export const E2E_LAST_NAME = 'Brewer';
