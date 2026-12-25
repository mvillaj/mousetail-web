import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FellowSession } from 'fellow-es1';
import {
  CONNECTION_CHANGED_MESSAGE,
  createSessionRenewer,
  formatSpan,
  RENEWAL_FAILED_MESSAGE,
} from '../fellow-session.ts';

const expired = () => Object.assign(new Error('Fellow API 401'), { status: 401 });
const jwt = (claims: object) =>
  `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

function setup(
  refresh: (s: FellowSession) => Promise<FellowSession>,
  { stillConnected = true } = {},
) {
  const saved: FellowSession[] = [];
  const logs: string[] = [];
  const loggedFor: string[] = [];
  let forgotten = 0;
  const renewer = createSessionRenewer({
    refresh,
    save: (_stored, session) => {
      if (stillConnected) saved.push(session);
      return stillConnected;
    },
    forget: () => {
      forgotten++;
    },
    log: (m, s) => {
      logs.push(m);
      loggedFor.push(s.userId);
    },
    now: () => new Date('2026-12-02T03:00:00Z'),
  });
  const stored = {
    userId: 'usr_1',
    session: { email: 'me@example.com', accessToken: 'old', refreshToken: 'r1' },
    connectedAt: '2026-12-02T01:00:00Z',
  };
  return { renewer, stored, saved, logs, loggedFor, forgotten: () => forgotten };
}

test('a refused token is renewed once, saved, and the call retried with it', async () => {
  const { renewer, stored, saved } = setup(async (s) => ({ ...s, accessToken: 'new' }));
  const seen: string[] = [];
  const result = await renewer.withSession(stored, async (s) => {
    seen.push(s.accessToken);
    if (s.accessToken === 'old') throw expired();
    return 'ok';
  });
  assert.equal(result, 'ok');
  assert.deepEqual(seen, ['old', 'new']);
  assert.equal(saved[0].accessToken, 'new');
});

test('a push that reports the 401 in its result is renewed the same way', async () => {
  const { renewer, stored } = setup(async (s) => ({ ...s, accessToken: 'new' }));
  const result = await renewer.withSession(
    stored,
    async (s) => ({ sessionExpired: s.accessToken === 'old' }),
    (r) => r.sessionExpired,
  );
  assert.equal(result.sessionExpired, false);
});

test('a refused refresh leaves the original 401 standing, forgets it, and logs its age', async () => {
  const { renewer, stored, saved, logs, loggedFor, forgotten } = setup(async () => {
    throw expired();
  });
  const err = await renewer
    .withSession(stored, async () => {
      throw expired();
    })
    .catch((e) => e);
  assert.equal(err.status, 401);
  assert.equal(saved.length, 0);
  assert.equal(forgotten(), 1);
  assert.match(logs[0], /refused the refresh token 2h after sign-in \(401\)/);
  assert.deepEqual(loggedFor, ['usr_1']);
});

for (const [why, failure] of [
  ['Fellow cannot be reached', new TypeError('fetch failed')],
  ['Fellow errors', Object.assign(new Error('Fellow API 503'), { status: 503 })],
  ['Fellow rate-limits', Object.assign(new Error('Fellow API 429'), { status: 429 })],
] as const) {
  test(`a refresh that fails because ${why} does not end the session`, async () => {
    const { renewer, stored, logs, forgotten } = setup(async () => {
      throw failure;
    });
    const err = await renewer
      .withSession(stored, async () => {
        throw expired();
      })
      .catch((e) => e);
    // Not a 401, so the route answers with an error and leaves the row alone.
    assert.equal(err.message, RENEWAL_FAILED_MESSAGE);
    assert.equal(err.status, undefined);
    assert.equal(forgotten(), 0);
    // Only the status or the error's type, never Fellow's answer.
    assert.match(logs[0], /not refused \((503|429|TypeError)\)\.$/);
    assert.ok(
      !logs.some((m) => /refused the refresh token/.test(m)),
      'a blip is not logged as a lifetime',
    );
  });
}

test('a push whose refresh fails that way throws rather than reporting an expired session', async () => {
  const { renewer, stored } = setup(async () => {
    throw new TypeError('fetch failed');
  });
  const err = await renewer
    .withSession(
      stored,
      async () => ({ sessionExpired: true }),
      (r) => r.sessionExpired,
    )
    .catch((e) => e);
  assert.equal(err.message, RENEWAL_FAILED_MESSAGE);
});

test('a renewal for a connection replaced meanwhile is discarded, not used', async () => {
  const { renewer, stored, saved } = setup(async (s) => ({ ...s, accessToken: 'new' }), {
    stillConnected: false,
  });
  const seen: string[] = [];
  const err = await renewer
    .withSession(stored, async (s) => {
      seen.push(s.accessToken);
      throw expired();
    })
    .catch((e) => e);
  assert.equal(err.message, CONNECTION_CHANGED_MESSAGE);
  assert.deepEqual(seen, ['old']);
  assert.equal(saved.length, 0);
});

test('without a refresh token nothing is attempted', async () => {
  let refreshed = false;
  const { renewer, stored } = setup(async (s) => {
    refreshed = true;
    return s;
  });
  const err = await renewer
    .withSession({ ...stored, session: { email: 'e', accessToken: 'old' } }, async () => {
      throw expired();
    })
    .catch((e) => e);
  assert.equal(err.status, 401);
  assert.equal(refreshed, false);
});

test('other failures are not treated as an expired session', async () => {
  let refreshed = false;
  const { renewer, stored } = setup(async (s) => {
    refreshed = true;
    return s;
  });
  const err = await renewer
    .withSession(stored, async () => {
      throw Object.assign(new Error('bad'), { status: 400 });
    })
    .catch((e) => e);
  assert.equal(err.status, 400);
  assert.equal(refreshed, false);
});

test('two calls that expire together share one refresh', async () => {
  let refreshes = 0;
  const { renewer, stored } = setup(async (s) => {
    refreshes++;
    await new Promise((r) => setTimeout(r, 5));
    return { ...s, accessToken: 'new', refreshToken: 'r2' };
  });
  const call = async (s: FellowSession) => {
    if (s.accessToken === 'old') throw expired();
    return s.accessToken;
  };
  const results = await Promise.all([
    renewer.withSession(stored, call),
    renewer.withSession(stored, call),
  ]);
  assert.deepEqual(results, ['new', 'new']);
  assert.equal(refreshes, 1);
});

test('a later call in the same request starts from the renewed session', async () => {
  const refreshedFrom: (string | undefined)[] = [];
  const { renewer, stored } = setup(async (s) => {
    refreshedFrom.push(s.refreshToken);
    return { ...s, accessToken: 'new', refreshToken: 'r2' };
  });
  const seen: string[] = [];
  const call = async (s: FellowSession) => {
    seen.push(s.accessToken);
    if (s.accessToken === 'old') throw expired();
  };
  await renewer.withSession(stored, call);
  await renewer.withSession(stored, call);
  assert.deepEqual(seen, ['old', 'new', 'new']);
  assert.deepEqual(refreshedFrom, ['r1']);
});

test('a request that shared another request’s refresh keeps the renewed session too', async () => {
  const { renewer, stored } = setup(async (s) => {
    await new Promise((r) => setTimeout(r, 5));
    return { ...s, accessToken: 'new', refreshToken: 'r2' };
  });
  const other = { ...stored };
  const call = async (s: FellowSession) => {
    if (s.accessToken === 'old') throw expired();
  };
  await Promise.all([renewer.withSession(stored, call), renewer.withSession(other, call)]);
  assert.equal(stored.session.refreshToken, 'r2');
  assert.equal(other.session.refreshToken, 'r2');
});

test('a renewal logs both lifetimes and whether the refresh token rotated, never a token', async () => {
  const access = jwt({ iat: 0, exp: 900 });
  const refresh = jwt({ iat: 0, exp: 30 * 86_400 });
  const { renewer, stored, logs } = setup(async (s) => ({
    ...s,
    accessToken: access,
    refreshToken: refresh,
  }));
  await renewer.withSession(stored, async (s) => {
    if (s.accessToken === 'old') throw expired();
  });
  assert.match(logs[0], /renewed 2h after sign-in/);
  assert.match(logs[0], /Access token good until .* \(15m\)/);
  assert.match(logs[0], /Refresh token rotated; good until .* \(30d\)/);
  assert.ok(!logs[0].includes(access) && !logs[0].includes(refresh));
});

test('formatSpan reads down to the minute', () => {
  assert.equal(formatSpan(90_061_000), '1d 1h 1m');
  assert.equal(formatSpan(15 * 60_000), '15m');
  assert.equal(formatSpan(30_000), '0m');
  assert.equal(formatSpan(2 * 86_400_000), '2d');
});
