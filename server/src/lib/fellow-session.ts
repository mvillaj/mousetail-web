import { isSessionExpired, tokenLifetime, type FellowSession } from 'fellow-es1';

// One user's stored connection, as far as renewing it goes.
export interface StoredSession {
  userId: string;
  session: FellowSession;
  // When the user last signed in with their password: the age a refresh is measured from.
  connectedAt?: string;
}

export interface SessionRenewerDeps {
  refresh(session: FellowSession): Promise<FellowSession>;
  // False when that connection is gone or a fresh sign-in replaced it meanwhile.
  save(stored: StoredSession, session: FellowSession): boolean;
  // Drop a refresh token Fellow refused, so nothing tries it again.
  forget(stored: StoredSession): void;
  log(message: string, stored: StoredSession): void;
  now?(): Date;
}

// What the user reads when a refresh fails for a reason other than Fellow refusing it.
export const RENEWAL_FAILED_MESSAGE =
  "Couldn't renew your Fellow sign-in just now. Try again in a moment.";

// What the user reads when their connection was replaced while a request renewed it.
export const CONNECTION_CHANGED_MESSAGE =
  'Your Fellow connection changed while this was running. Try again.';

// A 4xx other than timeout or rate limit: only Fellow refusing the token ends the session.
function isRefused(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  return (
    typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429
  );
}

// Retries a 401 once after a shared refresh; a blip throws without ending the session. Logs session age, never tokens.
export function createSessionRenewer(deps: SessionRenewerDeps) {
  const now = deps.now ?? (() => new Date());
  const inFlight = new Map<string, Promise<FellowSession | null>>();

  function renew(stored: StoredSession): Promise<FellowSession | null> {
    if (!stored.session.refreshToken) return Promise.resolve(null);
    const running = inFlight.get(stored.userId);
    if (running) return running;

    const age = describeAge(stored.connectedAt, now());
    const attempt = (async () => {
      let next: FellowSession;
      try {
        next = await deps.refresh(stored.session);
      } catch (err) {
        if (!isRefused(err)) {
          deps.log(`Fellow refresh failed ${age}, not refused (${failureKind(err)}).`, stored);
          throw new Error(RENEWAL_FAILED_MESSAGE, { cause: err });
        }
        deps.forget(stored);
        deps.log(
          `Fellow refused the refresh token ${age} (${(err as { status: number }).status}). The user has to sign in again.`,
          stored,
        );
        return null;
      } finally {
        inFlight.delete(stored.userId);
      }
      // A fresh sign-in replaced this session, so its tokens are neither stored nor used.
      if (!deps.save(stored, next)) {
        deps.log(
          'Fellow session renewed, but the connection was replaced meanwhile; discarded.',
          stored,
        );
        throw new Error(CONNECTION_CHANGED_MESSAGE);
      }
      deps.log(describeRenewal(stored.session, next, age), stored);
      return next;
    })();
    inFlight.set(stored.userId, attempt);
    return attempt;
  }

  // Later calls in the same request MUST NOT start from the replaced tokens, whoever's renewal it was.
  async function renewStored(stored: StoredSession): Promise<FellowSession | null> {
    const next = await renew(stored);
    if (next) stored.session = next;
    return next;
  }

  // `refused` is for calls that report a 401 in their result rather than throwing, as a push does.
  async function withSession<T>(
    stored: StoredSession,
    call: (session: FellowSession) => Promise<T>,
    refused: (result: T) => boolean = () => false,
  ): Promise<T> {
    let result: T;
    try {
      result = await call(stored.session);
    } catch (err) {
      if (!isSessionExpired(err)) throw err;
      const next = await renewStored(stored);
      if (!next) throw err;
      return call(next);
    }
    if (!refused(result)) return result;
    const next = await renewStored(stored);
    return next ? call(next) : result;
  }

  return { withSession };
}

// Fellow's status or the error type, never the message: it can carry the sign-in response body.
export function failureKind(err: unknown): string {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === 'number') return String(status);
  return err instanceof Error ? err.name : typeof err;
}

function describeAge(connectedAt: string | undefined, now: Date): string {
  const since = connectedAt ? Date.parse(connectedAt) : Number.NaN;
  return Number.isNaN(since)
    ? 'at an unknown time after sign-in'
    : `${formatSpan(now.getTime() - since)} after sign-in`;
}

function describeRenewal(before: FellowSession, after: FellowSession, age: string): string {
  const access = tokenLifetime(after.accessToken);
  const rotated = after.refreshToken !== before.refreshToken;
  const refresh = tokenLifetime(after.refreshToken);
  return [
    `Fellow session renewed ${age}.`,
    access ? `Access token good until ${until(access)}.` : 'Access token carries no expiry.',
    `Refresh token ${rotated ? 'rotated' : 'reused'};`,
    refresh
      ? `good until ${until(refresh)}.`
      : 'it carries no expiry, so its lifetime shows only when Fellow refuses it.',
  ].join(' ');
}

function until(life: { issuedAt: Date; expiresAt: Date }): string {
  const span = formatSpan(life.expiresAt.getTime() - life.issuedAt.getTime());
  return `${life.expiresAt.toISOString()} (${span})`;
}

// 90061000 -> "1d 1h 1m". Down to the minute; under one reads "0m".
export function formatSpan(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  const parts = [d ? `${d}d` : '', h ? `${h}h` : '', m || (!d && !h) ? `${m}m` : ''];
  return parts.filter(Boolean).join(' ');
}
