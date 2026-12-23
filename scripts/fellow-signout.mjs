#!/usr/bin/env node
// Does Fellow's sign-out revoke a session, and only that one? `node scripts/fellow-signout.mjs` asks for the login.
// Opens two sessions, signs out of A, then tries to renew both. It may sign the account out everywhere.

import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

const HOST =
  process.env.FELLOW_API_HOST ?? 'https://l8qtmnc692.execute-api.us-west-2.amazonaws.com';
const USER_AGENT = process.env.FELLOW_USER_AGENT ?? 'Fellow/5 CFNetwork/1568.300.101 Darwin/24.2.0';

const bold = (s) => `\x1b[1m${s}\x1b[0m`;

async function ask(question, { hidden = false } = {}) {
  let muted = false;
  const output = new Writable({
    write(chunk, encoding, done) {
      if (!muted) process.stdout.write(chunk, encoding);
      done();
    },
  });
  const prompt = createInterface({ input: process.stdin, output, terminal: true });
  prompt.on('SIGINT', () => {
    console.log();
    process.exit(130);
  });
  const answer = prompt.question(question);
  muted = hidden;
  const value = await answer;
  prompt.close();
  if (hidden) console.log();
  return value;
}

async function call(path, { method = 'POST', token, body } = {}) {
  const res = await fetch(`${HOST}${path}`, {
    method,
    signal: AbortSignal.timeout(20_000),
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': USER_AGENT,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    // An empty or non-JSON answer: the status is enough.
  }
  return { status: res.status, ok: res.ok, body: parsed };
}

// Bodies MUST NOT be printed: they can hold tokens. Statuses and field names are safe.
function report(label, res) {
  const fields = res.body && typeof res.body === 'object' ? Object.keys(res.body).join(', ') : '';
  console.log(`  ${label.padEnd(44)} ${res.status}${fields ? `  (${fields})` : ''}`);
}

function stop(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

async function login(name, email, password) {
  const res = await call('/v1/auth/login', { body: { email, password } });
  report(`${name}: sign in`, res);
  if (!res.ok || !res.body?.accessToken) stop('Sign-in failed. Nothing was tested.');
  if (!res.body.refreshToken) stop('Fellow sent no refresh token. Nothing was tested.');
  return { accessToken: res.body.accessToken, refreshToken: res.body.refreshToken };
}

async function renew(label, session, bearer = session.accessToken) {
  const res = await call('/v2/auth/refresh-token', {
    token: bearer,
    body: { refreshToken: session.refreshToken },
  });
  report(label, res);
  if (res.ok && res.body?.accessToken) {
    session.accessToken = res.body.accessToken;
    session.refreshToken = res.body.refreshToken ?? session.refreshToken;
    return 'works';
  }
  // Only a refusal counts as revoked; a timeout, rate limit or server error proves nothing.
  const refused = res.status >= 400 && res.status < 500 && ![408, 429].includes(res.status);
  return refused ? 'refused' : 'unclear';
}

async function signOut(name, session) {
  const res = await call('/v2/auth/sign-out', {
    token: session.accessToken,
    body: { refreshToken: session.refreshToken },
  });
  report(`${name}: sign out, refresh token in body`, res);
  if (res.status !== 400) return res;
  // Fellow may refuse a field it doesn't expect.
  const bare = await call('/v2/auth/sign-out', { token: session.accessToken });
  report(`${name}: sign out, no body`, bare);
  return bare;
}

console.log('This may sign you out of the Fellow app on your phone. Ctrl+C to stop.\n');
const email = process.env.FELLOW_EMAIL ?? (await ask('Fellow email: '));
const password = process.env.FELLOW_PASSWORD ?? (await ask('Fellow password: ', { hidden: true }));
if (!email || !password) stop('An email and password are required.');

console.log(`\n${bold('1. Open two sessions')}`);
const a = await login('A', email, password);
const b = await login('B', email, password);

console.log(`\n${bold('2. Check both renew')}`);
const before = [await renew('A: renew', a), await renew('B: renew', b)];
if (before.some((result) => result !== 'works')) {
  stop('Both sessions must renew before sign-out, or the test proves nothing.');
}

console.log(`\n${bold('3. Sign out of A')}`);
const signedOut = await signOut('A', a);
if (!signedOut.ok) stop('Fellow refused the sign-out, so it may need something else sent.');

console.log(`\n${bold('4. Try both again')}`);
const afterA = await renew('A: renew', a);
const afterB = await renew('B: renew', b);
const devices = await call('/v1/devices?dataType=real', { method: 'GET', token: a.accessToken });
report('A: list devices with its access token', devices);
// Tells a revoked refresh token from a revoked access token, which a renewal also needs.
const borrowed =
  afterA === 'refused' && afterB === 'works'
    ? await renew("A: renew with B's access token", { ...a }, b.accessToken)
    : null;

console.log(`\n${bold('Result')}`);
if (afterA === 'works') {
  console.log('  Sign-out does NOT revoke: A still renews.');
} else if (afterA === 'unclear' || afterB === 'unclear' || borrowed === 'unclear') {
  console.log('  Unclear: Fellow failed to answer properly. Try again later.');
} else if (afterB === 'refused') {
  console.log('  Sign-out ends EVERY session: B was refused too.');
} else if (borrowed === 'works') {
  console.log("  Partly: A's own renewal is refused, but its refresh token works with B's token.");
} else {
  console.log('  Sign-out revokes A only: A is refused and B still renews.');
}

if (afterB === 'works') {
  console.log(`\n${bold('Clean up')}`);
  await signOut('B', b);
}
console.log('\nNow open the Fellow app on your phone and check it is still signed in.');
