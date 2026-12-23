import { isSessionExpired, type FellowSession } from 'fellow-es1';
import { failureKind } from './fellow-session.ts';

export interface SignOutDeps {
  signOut(session: FellowSession): Promise<void>;
  refresh(session: FellowSession): Promise<FellowSession>;
  log(message: string): void;
  timeoutMs?: number;
}

// Long enough for a renewal and a sign-out, short enough to wait on after pressing Disconnect.
const DEFAULT_TIMEOUT_MS = 5_000;

// Revokes a session at Fellow. Never throws: the caller has already deleted its copy, and Fellow
// being down MUST NOT stop a user disconnecting. The log says when the session was left open.
export async function endFellowSession(session: FellowSession, deps: SignOutDeps): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<string>((resolve) => {
    timer = setTimeout(
      () => resolve('Fellow sign-out took too long; the session may still be open.'),
      deps.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    );
  });
  const attempt = revoke(session, deps).then(
    () => 'Fellow session signed out.',
    (err: unknown) =>
      `Fellow sign-out failed (${failureKind(err)}); the session may still be open.`,
  );
  deps.log(await Promise.race([attempt, timeout]));
  clearTimeout(timer);
}

// Access tokens last 15 minutes, so the stored one has usually expired and needs renewing first.
async function revoke(session: FellowSession, { signOut, refresh }: SignOutDeps) {
  try {
    await signOut(session);
  } catch (err) {
    if (!isSessionExpired(err) || !session.refreshToken) throw err;
    await signOut(await refresh(session));
  }
}
