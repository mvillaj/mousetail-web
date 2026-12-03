import type { FellowSession } from '../fellow/types.ts';
import { isSessionExpired, tokenLifetime } from '../fellow/live.ts';

/** One user's stored connection, as far as renewing it goes. */
export interface StoredSession {
  userId: string;
  session: FellowSession;
  /** When the user last signed in with their password: the age a refresh is measured from. */
  connectedAt?: string;
}

export interface SessionRenewerDeps {
  refresh(session: FellowSession): Promise<FellowSession>;
  /**
   * Persist the renewed tokens onto the connection they came from. False when
   * that connection is gone or was replaced by a fresh sign-in meanwhile.
   */
  save(stored: StoredSession, session: FellowSession): boolean;
  /** Drop a refresh token Fellow refused, so nothing tries it again. */
  forget(stored: StoredSession): void;
  log(message: string): void;
  now?(): Date;
}

/** What the user reads when a refresh fails for a reason other than Fellow refusing it. */
export const RENEWAL_FAILED_MESSAGE =
  "Couldn't renew your Fellow sign-in just now. Try again in a moment.";

/** What the user reads when their connection was replaced while a request renewed it. */
export const CONNECTION_CHANGED_MESSAGE =
  'Your Fellow connection changed while this was running. Try again.';

/**
 * Fellow said no to the refresh token itself, as opposed to not answering: a
 * 4xx other than a timeout or a rate limit. Only this ends the session.
 */
function isRefused(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  return (
    typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429
  );
}

/**
 * Keeps a Fellow connection alive past its 15-minute access token.
 *
 * A call that Fellow answers with 401 is retried once with a token from the
 * refresh call. If there is no refresh token, or Fellow refuses it, the
 * original 401 stands and the route ends the session as before; a refused
 * refresh token is also forgotten. If the refresh fails any other way (Fellow
 * down, a timeout), that error is thrown instead: the session is not ended
 * over a blip, and the refresh token stays for the next try.
 *
 * Two requests that expire together share one refresh: if Fellow rotates
 * refresh tokens, a second refresh with the old one would fail and sign the
 * user out for nothing.
 *
 * Each renewal and each refused refresh is logged with the session's age, so
 * the log shows how long a refresh token actually lasts. The tokens never are.
 *
 * The dependencies are passed in so this can be tested without a database.
 */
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
          deps.log(`Fellow refresh failed ${age}, not refused (${failureKind(err)}).`);
          throw new Error(RENEWAL_FAILED_MESSAGE, { cause: err });
        }
        deps.forget(stored);
        deps.log(
          `Fellow refused the refresh token ${age} (${(err as { status: number }).status}). The user has to sign in again.`,
        );
        return null;
      } finally {
        inFlight.delete(stored.userId);
      }
      // A fresh sign-in landed meanwhile: these tokens belong to the one it
      // replaced, so they are neither stored nor used.
      if (!deps.save(stored, next)) {
        deps.log('Fellow session renewed, but the connection was replaced meanwhile; discarded.');
        throw new Error(CONNECTION_CHANGED_MESSAGE);
      }
      deps.log(describeRenewal(stored.session, next, age));
      return next;
    })();
    inFlight.set(stored.userId, attempt);
    return attempt;
  }

  /**
   * Run a Fellow call, renewing the session once if Fellow refuses its token.
   * `refused` is for calls that report a 401 in their result rather than
   * throwing it, as a push does.
   */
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
      const next = await renew(stored);
      if (!next) throw err;
      return call(next);
    }
    if (!refused(result)) return result;
    const next = await renew(stored);
    return next ? call(next) : result;
  }

  return { withSession };
}

/**
 * What kind of failure, for the log: Fellow's status, or the error's type when
 * Fellow never answered. Never the message, which for a Fellow error carries
 * the sign-in endpoint's response body.
 */
function failureKind(err: unknown): string {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === 'number') return String(status);
  return err instanceof Error ? err.name : typeof err;
}

function describeAge(connectedAt: string | undefined, now: Date): string {
  const since = connectedAt ? Date.parse(connectedAt) : NaN;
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

/** 90061000 -> "1d 1h 1m". Down to the minute; under one reads "0m". */
export function formatSpan(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  const parts = [d ? `${d}d` : '', h ? `${h}h` : '', m || (!d && !h) ? `${m}m` : ''];
  return parts.filter(Boolean).join(' ');
}
