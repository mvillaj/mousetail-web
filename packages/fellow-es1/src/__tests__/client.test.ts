import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { inspect } from 'node:util';
import {
  createFellowClient,
  FellowApiError,
  isEditable,
  isMachineText,
  isSessionExpired,
  profileOrigin,
  toMachineText,
  tokenLifetime,
  type Es1WireProfile,
  type Es1WireProfileRead,
} from '../index.ts';

const SESSION = { email: 'me@example.com', accessToken: 'tok' };

// Illustrative values: these tests cover requests and folders, not the profile's contents.
const CUSTOM: Es1WireProfileRead = {
  id: 'fp_custom',
  title: 'Weekday',
  notes: 'Washed Ethiopia',
  grindSize: 1,
  dose: 17,
  ratio: 2.2,
  temperature: 92,
  adaptive: false,
  decliningTemp: 'off',
  transition: 'smooth',
  preInfusionEnabled: false,
  preInfusionHoldPressure: 3,
  preInfusionFillFlowRate: 4.5,
  preInfusionDuration: 5,
  infusion: [{ duration: 25, pressure: 8 }],
  rampDownEnabled: false,
  rampDownEndPressure: null,
  rampDownDuration: null,
  folder: 'custom',
  settingsVersion: 0,
};

function answering(status: number, body: unknown) {
  const fetch = mock.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    body === undefined
      ? new Response(null, { status })
      : new Response(JSON.stringify(body), { status }),
  );
  const client = createFellowClient({ userAgent: 'Test/1', host: 'https://fellow.test', fetch });
  const call = (i = 0) => fetch.mock.calls[i]!.arguments as [string, RequestInit];
  return { client, fetch, call };
}

test('every request carries the chosen User-Agent and goes to the chosen host', async () => {
  const { client, call } = answering(200, []);
  await client.listProfiles(SESSION, 'FS_1');
  const [url, init] = call();
  assert.equal(url, 'https://fellow.test/v2/solo/devices/FS_1/profiles');
  assert.equal((init.headers as Record<string, string>)['User-Agent'], 'Test/1');
  assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer tok');
});

test('the global fetch is used when none is given, looked up on each request', async (t) => {
  const fetch = mock.method(globalThis, 'fetch', async () => new Response('[]', { status: 200 }));
  t.after(() => fetch.mock.restore());

  await createFellowClient({ userAgent: 'Test/1' }).listProfiles(SESSION, 'FS_1');
  assert.equal(fetch.mock.callCount(), 1);
});

test('an empty host means the default, and a trailing slash is dropped', async (t) => {
  const fetch = mock.method(globalThis, 'fetch', async () => new Response('[]', { status: 200 }));
  t.after(() => fetch.mock.restore());

  await createFellowClient({ userAgent: 'Test/1', host: '' }).listProfiles(SESSION, 'FS_1');
  await createFellowClient({ userAgent: 'Test/1', host: 'https://proxy.test/' }).listProfiles(
    SESSION,
    'FS_1',
  );
  const [first, second] = fetch.mock.calls.map((c) => String(c.arguments[0]));
  assert.match(first, /^https:\/\/[^/]+\.amazonaws\.com\/v2\/solo\//);
  assert.equal(second, 'https://proxy.test/v2/solo/devices/FS_1/profiles');
});

test('every Fellow request is bounded in time', async () => {
  const { client, call } = answering(200, []);
  await client.listProfiles(SESSION, 'FS_1');
  assert.ok(call()[1].signal instanceof AbortSignal);
});

test('brewer profiles live under /v1, espresso under /v2/solo', async () => {
  const { client, call } = answering(200, []);
  await client.listProfiles(SESSION, 'FB_1');
  assert.equal(call()[0], 'https://fellow.test/v1/devices/FB_1/profiles');
});

test('ids from the caller stay inside their path segment', async () => {
  const { client, call } = answering(200, []);
  await client.listProfiles(SESSION, 'FS_1/../../../v1/devices');
  const [url] = call();
  assert.match(url, /\/v2\/solo\/devices\/FS_1%2F..%2F..%2F..%2Fv1%2Fdevices\/profiles$/);
  assert.equal(new URL(url).pathname.split('/').length, 6);
});

test("a rejection throws FellowApiError with Fellow's status, body and reasons", async () => {
  const rejected = {
    message: [
      'temperature must not be greater than 94',
      'title must be shorter than 30 characters',
    ],
    error: 'Bad Request',
    statusCode: 400,
  };
  const { client } = answering(400, rejected);
  const payload: Es1WireProfile = CUSTOM;
  const err = await client.createProfile(SESSION, 'FS_1', payload).catch((e: unknown) => e);
  assert.ok(err instanceof FellowApiError);
  assert.equal(err.status, 400);
  assert.deepEqual(err.body, rejected);
  assert.equal(
    err.reason,
    'temperature must not be greater than 94; title must be shorter than 30 characters',
  );
  assert.match(err.message, /^Fellow API 400 on \/v2\/solo\/devices\/FS_1\/profiles: /);
});

test("Fellow's answer stays out of the error's message, JSON and printed form", async () => {
  const { client } = answering(401, { message: 'Unauthorized', refreshToken: 'leaked-token' });
  const err = await client.refresh({ ...SESSION, refreshToken: 'r1' }).catch((e: unknown) => e);
  assert.ok(err instanceof FellowApiError);
  assert.equal(err.message, 'Fellow API 401 on /v2/auth/refresh-token: Unauthorized');
  assert.doesNotMatch(`${err.stack} ${JSON.stringify(err)} ${inspect(err)}`, /leaked-token/);
});

test('an answer with no reason leaves just the status and path', async () => {
  const { client } = answering(400, { refreshToken: 'leaked-token' });
  const err = await client.listProfiles(SESSION, 'FS_1').catch((e: unknown) => e);
  assert.equal((err as Error).message, 'Fellow API 400 on /v2/solo/devices/FS_1/profiles');
});

test('a server error is retried before it is thrown', async () => {
  const { client, fetch } = answering(503, { message: 'down' });
  const err = await client.listProfiles(SESSION, 'FS_1').catch((e: unknown) => e);
  assert.ok(err instanceof FellowApiError);
  assert.equal(fetch.mock.callCount(), 4);
});

test('a Fellow that cannot be reached throws the network error, not a FellowApiError', async () => {
  const fetch = mock.fn(async () => {
    throw new TypeError('fetch failed');
  });
  const client = createFellowClient({ userAgent: 'Test/1', fetch });
  await assert.rejects(client.listProfiles(SESSION, 'FS_1'), TypeError);
});

test('a 401 from a read is an expired session', async () => {
  const { client } = answering(401, { message: 'Unauthorized' });
  const err = await client.listProfiles(SESSION, 'FS_1').catch((e: unknown) => e);
  assert.equal(isSessionExpired(err), true);
  assert.equal(isSessionExpired(new Error('fetch failed')), false);
  assert.equal(isSessionExpired(null), false);
});

test('signing in keeps the refresh token Fellow returns', async () => {
  const { client, call } = answering(201, { accessToken: 'a1', refreshToken: 'r1' });
  const session = await client.login('me@example.com', 'pw');
  assert.deepEqual(session, { email: 'me@example.com', accessToken: 'a1', refreshToken: 'r1' });
  assert.equal(call()[0], 'https://fellow.test/v1/auth/login');
});

test('a refresh posts the refresh token to /v2, with the expired access token as bearer', async () => {
  const { client, call } = answering(201, { accessToken: 'a2', refreshToken: 'r2' });
  const next = await client.refresh({ ...SESSION, refreshToken: 'r1' });
  const [url, init] = call();
  assert.match(url, /\/v2\/auth\/refresh-token$/);
  assert.equal(init.method, 'POST');
  assert.deepEqual(JSON.parse(String(init.body)), { refreshToken: 'r1' });
  // Without it Fellow answers 401 "Invalid access token".
  assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer tok');
  assert.deepEqual(next, { email: SESSION.email, accessToken: 'a2', refreshToken: 'r2' });
});

test('a refresh that returns no new refresh token keeps the old one', async () => {
  const { client } = answering(201, { accessToken: 'a2' });
  const next = await client.refresh({ ...SESSION, refreshToken: 'r1' });
  assert.equal(next.refreshToken, 'r1');
});

test('a refused refresh is an expired session', async () => {
  const { client } = answering(401, { message: 'Unauthorized' });
  const err = await client.refresh({ ...SESSION, refreshToken: 'r1' }).catch((e: unknown) => e);
  assert.equal(isSessionExpired(err), true);
});

test('a session without a refresh token is not sent to Fellow', async () => {
  const { client, fetch } = answering(201, { accessToken: 'a2' });
  await assert.rejects(client.refresh(SESSION), /No Fellow refresh token/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('signing out posts the refresh token to /v2, with the access token as bearer', async () => {
  const { client, call } = answering(201, {});
  await client.signOut({ ...SESSION, refreshToken: 'r1' });
  const [url, init] = call();
  assert.equal(url, 'https://fellow.test/v2/auth/sign-out');
  assert.equal(init.method, 'POST');
  assert.deepEqual(JSON.parse(String(init.body)), { refreshToken: 'r1' });
  assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer tok');
});

// A JWT-shaped token with the given claims; the signature is never checked here.
const jwt = (claims: object) =>
  `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

test("a token's lifetime is read from its claims, and anything else is null", () => {
  const life = tokenLifetime(jwt({ iat: 1_000, exp: 1_900 }));
  assert.ok(life);
  assert.equal(life.expiresAt.getTime(), 1_900_000);
  assert.equal(life.expiresAt.getTime() - life.issuedAt.getTime(), 900_000);
  assert.equal(tokenLifetime('opaque-token'), null);
  assert.equal(tokenLifetime(jwt({ sub: 'x' })), null);
  assert.equal(tokenLifetime(undefined), null);
});

test('devices are classified by id, sku, type and name, never guessed', async () => {
  const { client } = answering(200, [
    { id: 'FS_1', sku: '1SSE001', deviceType: 'Solo', displayName: 'Espresso', isConnected: true },
    { id: 'FB_1', sku: 'EBRWS1', displayName: 'Aiden', ibSelectedProfileId: 'plocal1' },
    { id: 'XX_1', displayName: 'Kettle' },
  ]);
  const [es1, aiden, other] = await client.listDevices(SESSION);
  assert.equal(es1.family, 'espresso');
  assert.equal(es1.model, 'Espresso Series 1');
  assert.equal(es1.isConnected, true);
  assert.equal(aiden.family, 'brewer');
  assert.equal(aiden.activeProfileId, 'plocal1');
  assert.equal(other.family, 'unknown');
  assert.equal(other.isConnected, false);
});

test('creating posts the payload, updating patches the profile', async () => {
  const { client, call } = answering(201, { id: 'fp_1' });
  assert.deepEqual(await client.createProfile(SESSION, 'FS_1', CUSTOM), { id: 'fp_1' });
  assert.equal(call(0)[1].method, 'POST');
  assert.equal(JSON.parse(String(call(0)[1].body)).title, 'Weekday');

  await client.updateProfile(SESSION, 'FS_1', 'fp_1', CUSTOM);
  assert.equal(call(1)[0], 'https://fellow.test/v2/solo/devices/FS_1/profiles/fp_1');
  assert.equal(call(1)[1].method, 'PATCH');
});

test('deleting sends DELETE to the profile', async () => {
  const { client, call } = answering(204, undefined);
  await client.deleteProfile(SESSION, 'FS_1', 'fp_1');
  assert.equal(call()[0], 'https://fellow.test/v2/solo/devices/FS_1/profiles/fp_1');
  assert.equal(call()[1].method, 'DELETE');
});

test('an ES1 delete carries a settingsVersion in Unix seconds, a brewer delete no body', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_790_000_000_999 });
  const { client, call } = answering(204, undefined);
  await client.deleteProfile(SESSION, 'FS_1', 'fp_1');
  assert.deepEqual(JSON.parse(String(call(0)[1].body)), { settingsVersion: 1_790_000_000 });

  await client.deleteProfile(SESSION, 'FB_1', 'p1');
  assert.equal(call(1)[1].body, undefined);
});

test('making a profile active patches the machine, not the profile', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_790_000_000_999 });
  const { client, call } = answering(204, undefined);
  await client.setActiveProfile(SESSION, 'FS_1', '1_lightroast');
  const [url, init] = call();
  assert.equal(url, 'https://fellow.test/v2/solo/devices/FS_1/active-profile');
  assert.equal(init.method, 'PATCH');
  assert.deepEqual(JSON.parse(String(init.body)), {
    profileId: '1_lightroast',
    settingsVersion: 1_790_000_000,
  });
});

test('a brewer is refused before anything is sent', async () => {
  const { client, fetch } = answering(204, undefined);
  await assert.rejects(client.setActiveProfile(SESSION, 'FB_1', 'p1'), /Only an ES1/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('sharing posts to the profile and returns the brew.link Fellow made', async () => {
  const { client, call } = answering(201, { link: 'https://brew.link/p/tOgFKQHSPZ/espresso' });
  const link = await client.shareProfile(SESSION, 'FS_1', 'fp_1');
  assert.equal(link, 'https://brew.link/p/tOgFKQHSPZ/espresso');
  const [url, init] = call();
  assert.match(url, /\/v2\/solo\/devices\/FS_1\/profiles\/fp_1\/share$/);
  assert.equal(init.method, 'POST');
});

test('a share answer that is not a brew.link is refused, not passed on', async () => {
  const { client } = answering(201, { link: 'https://example.com/p/1' });
  await assert.rejects(client.shareProfile(SESSION, 'FS_1', 'fp_1'), /without a brew\.link$/);
});

test('folders map to an origin, and an unrecognised or missing one is read-only', () => {
  assert.equal(profileOrigin(CUSTOM), 'custom');
  assert.equal(profileOrigin({ ...CUSTOM, folder: 'fellow' }), 'factory');
  assert.equal(profileOrigin({ ...CUSTOM, folder: 'drops' }), 'drop');
  assert.equal(profileOrigin({ ...CUSTOM, folder: '' }), 'factory');
  assert.equal(profileOrigin({ ...CUSTOM, folder: 'somethingNew' }), 'factory');
  // @ts-expect-error Fellow has sent records without a folder.
  assert.equal(profileOrigin({ ...CUSTOM, folder: undefined }), 'factory');
  // @ts-expect-error Fellow has sent records without a folder.
  assert.equal(profileOrigin({ ...CUSTOM, folder: null }), 'factory');
});

test('folder matching is case- and whitespace-insensitive', () => {
  // A real account spells it "Fellow", and has both "drops" and "Drops".
  assert.equal(profileOrigin({ ...CUSTOM, folder: 'Fellow' }), 'factory');
  assert.equal(profileOrigin({ ...CUSTOM, folder: 'FELLOW' }), 'factory');
  assert.equal(profileOrigin({ ...CUSTOM, folder: '  fellow ' }), 'factory');
  assert.equal(profileOrigin({ ...CUSTOM, folder: 'Drops' }), 'drop');
  assert.equal(profileOrigin({ ...CUSTOM, folder: 'Custom' }), 'custom');
});

test('isDefaultProfile marks a factory profile whatever the folder says', () => {
  assert.equal(profileOrigin({ ...CUSTOM, isDefaultProfile: true }), 'factory');
  assert.equal(profileOrigin({ ...CUSTOM, isDefaultProfile: false }), 'custom');
});

test('only a custom profile is editable', () => {
  assert.equal(isEditable(CUSTOM), true);
  assert.equal(isEditable({ ...CUSTOM, folder: 'Fellow' }), false);
  assert.equal(isEditable({ ...CUSTOM, folder: 'mystery' }), false);
});

test('text reaches the ES1 as plain ASCII, and plain ASCII is left alone', () => {
  assert.equal(toMachineText('Straße Øl Œuvre'), 'Strasse Ol OEuvre');
  assert.equal(
    toMachineText('Finca El Paraíso · Stepped down…'),
    'Finca El Paraiso - Stepped down...',
  );
  assert.equal(toMachineText('  Two  spaces\tand a tab '), '  Two  spaces\tand a tab ');
  assert.equal(isMachineText('Kenya light'), true);
  assert.equal(isMachineText('☕'), false);
});
