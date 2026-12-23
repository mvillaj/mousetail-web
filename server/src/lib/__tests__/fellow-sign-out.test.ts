import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FellowSession } from 'fellow-es1';
import { endFellowSession } from '../fellow-sign-out.ts';

const SESSION: FellowSession = { email: 'me@example.com', accessToken: 'old', refreshToken: 'r1' };
const failing = (status: number) => Object.assign(new Error('secret-body'), { status });

function setup(signOut: (s: FellowSession) => Promise<void>) {
  const signedOut: string[] = [];
  const logs: string[] = [];
  const deps = {
    signOut: async (s: FellowSession) => {
      await signOut(s);
      signedOut.push(s.accessToken);
    },
    refresh: async (s: FellowSession): Promise<FellowSession> => ({ ...s, accessToken: 'new' }),
    log: (message: string) => {
      logs.push(message);
    },
    timeoutMs: 1_000,
  };
  return { deps, signedOut, logs };
}

test('a live session is signed out as it is', async () => {
  const { deps, signedOut, logs } = setup(async () => {});
  await endFellowSession(SESSION, deps);
  assert.deepEqual(signedOut, ['old']);
  assert.deepEqual(logs, ['Fellow session signed out.']);
});

test('an expired access token is renewed first, so the refresh token is still revoked', async () => {
  const { deps, signedOut } = setup(async (s) => {
    if (s.accessToken === 'old') throw failing(401);
  });
  await endFellowSession(SESSION, deps);
  assert.deepEqual(signedOut, ['new']);
});

test('Fellow failing does not throw, and the log gives the status but not the answer', async () => {
  const { deps, logs } = setup(async () => {
    throw failing(503);
  });
  await endFellowSession(SESSION, deps);
  assert.deepEqual(logs, ['Fellow sign-out failed (503); the session may still be open.']);
});

test('a refused renewal does not throw', async () => {
  const { deps, logs } = setup(async () => {
    throw failing(401);
  });
  deps.refresh = async () => {
    throw failing(401);
  };
  await endFellowSession(SESSION, deps);
  assert.match(logs[0], /failed \(401\)/);
});

test('Fellow never answering does not hold the user up', async () => {
  const { deps, logs } = setup(() => new Promise(() => {}));
  await endFellowSession(SESSION, { ...deps, timeoutMs: 5 });
  assert.match(logs[0], /took too long/);
});
