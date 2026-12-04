// Structural rather than Clerk's `User`, so it can be tested with a plain object.
export interface ClerkProfile {
  firstName: string | null;
  lastName: string | null;
  username: string | null;
  primaryEmailAddress?: { emailAddress: string } | null;
  emailAddresses: { emailAddress: string }[];
}

// Shared by first-sight provisioning and the account page, so both read the same.
export function profileFromClerk(
  clerkSubject: string,
  profile: ClerkProfile,
): { email: string; displayName: string } {
  const email =
    profile.primaryEmailAddress?.emailAddress ?? profile.emailAddresses[0]?.emailAddress ?? null;
  const displayName =
    [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim() ||
    profile.username ||
    email?.split('@')[0] ||
    'Brewer';

  // `email` is UNIQUE and Clerk allows accounts without one; a synthetic address keeps the insert from failing.
  return { email: email ?? `${clerkSubject}@clerk.local`, displayName };
}

// Prefer Clerk's per-field `longMessage` over the generic "Unprocessable Entity".
export function clerkErrorMessage(err: unknown): string {
  const first = (err as { errors?: { longMessage?: string; message?: string }[] })?.errors?.[0];
  return first?.longMessage ?? first?.message ?? 'Clerk would not save that change. Try again.';
}
