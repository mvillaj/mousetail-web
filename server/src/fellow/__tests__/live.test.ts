import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import {
  describePayloadLoss,
  explainLoginFailure,
  fromEs1Wire,
  isEditable,
  isSessionExpired,
  liveFellowClient,
  machineNameClash,
  preservedFrom,
  profileOrigin,
  SESSION_EXPIRED_MESSAGE,
  toEs1Payload,
  toMachineText,
  tokenLifetime,
} from '../live.ts';
import type { Es1WireProfileRead } from '../live.ts';

// Verbatim from a real account, trimmed: the mapping is reverse-engineered, so a wire change should fail here.

// Factory profile. Six flat infusion steps are how the ES1 spells a lever curve.
const LEVER: Es1WireProfileRead = {
  id: '5_lever',
  title: 'Lever',
  grindSize: 0,
  dose: 18,
  ratio: 2.5,
  temperature: 94,
  transition: 'smooth',
  adaptive: false,
  decliningTemp: 'off',
  preInfusionEnabled: true,
  preInfusionHoldPressure: 3,
  preInfusionFillFlowRate: 3,
  preInfusionDuration: 10,
  infusion: [
    { duration: 5, pressure: 9 },
    { duration: 5, pressure: 8 },
    { duration: 5, pressure: 7 },
    { duration: 5, pressure: 6 },
    { duration: 5, pressure: 5 },
    { duration: 5, pressure: 4 },
  ],
  rampDownEnabled: false,
  rampDownEndPressure: 3,
  rampDownDuration: 5,
  folder: 'fellow',
  notes: 'Built to mimic the pressure curve of a spring lever machine.',
  settingsVersion: 0,
};

// A user profile, with a ramp-down actually enabled.
const CUSTOM: Es1WireProfileRead = {
  id: 'vB6YrHqqUllak3x',
  title: 'My Brew3',
  grindSize: 2,
  dose: 18,
  ratio: 2,
  temperature: 93.5,
  transition: 'fast',
  adaptive: false,
  decliningTemp: 'on',
  preInfusionEnabled: true,
  preInfusionHoldPressure: 9,
  preInfusionFillFlowRate: 4.5,
  preInfusionDuration: 1,
  infusion: [{ duration: 20, pressure: 9 }],
  rampDownEnabled: true,
  rampDownEndPressure: 6,
  rampDownDuration: 5,
  folder: 'custom',
  notes: '',
  settingsVersion: 1787926991,
  synced: true,
  version: 16,
};

test('a factory lever profile becomes pre-infusion plus six flat infusion stages', () => {
  const p = fromEs1Wire(LEVER);
  assert.equal(p.stages.length, 7);
  assert.equal(p.stages[0].kind, 'preinfusion');
  assert.equal(p.stages[0].durationS, 10);
  assert.equal(p.stages[0].flowLimitMlS, 3, 'pre-infusion carries a real flow field');
  assert.deepEqual(
    p.stages.slice(1).map((s) => s.pressureBar),
    [9, 8, 7, 6, 5, 4],
  );
  assert.ok(
    p.stages.every((s) => s.kind !== 'rampdown'),
    'rampDownEnabled is false, so no ramp stage even though the fields are populated',
  );
});

test('a ramp-down starts at the final infusion pressure and falls to the end pressure', () => {
  const ramp = fromEs1Wire(CUSTOM).stages.find((s) => s.kind === 'rampdown');
  assert.ok(ramp);
  assert.equal(ramp.pressureBar, 9);
  assert.equal(ramp.endPressureBar, 6);
  assert.equal(ramp.durationS, 5);
});

test('wire -> model -> wire preserves the shot', () => {
  for (const wire of [LEVER, CUSTOM]) {
    const out = toEs1Payload(fromEs1Wire(wire));
    assert.deepEqual(out.infusion, wire.infusion, wire.title);
    assert.equal(out.preInfusionEnabled, wire.preInfusionEnabled, wire.title);
    assert.equal(out.preInfusionDuration, wire.preInfusionDuration, wire.title);
    assert.equal(out.preInfusionHoldPressure, wire.preInfusionHoldPressure, wire.title);
    assert.equal(out.preInfusionFillFlowRate, wire.preInfusionFillFlowRate, wire.title);
    assert.equal(out.rampDownEnabled, wire.rampDownEnabled, wire.title);
    assert.equal(out.dose, wire.dose, wire.title);
    assert.equal(out.ratio, wire.ratio, wire.title);
    assert.equal(out.temperature, wire.temperature, wire.title);
    assert.equal(out.grindSize, wire.grindSize, wire.title);
  }
});

test('a round-tripped ramp-down keeps its end pressure and duration', () => {
  const out = toEs1Payload(fromEs1Wire(CUSTOM));
  assert.equal(out.rampDownEndPressure, 6);
  assert.equal(out.rampDownDuration, 5);
});

test('everything we write lands in the custom folder', () => {
  assert.equal(toEs1Payload(fromEs1Wire(LEVER)).folder, 'custom');
  assert.equal(profileOrigin(LEVER), 'factory');
  assert.equal(profileOrigin(CUSTOM), 'custom');
  assert.equal(profileOrigin({ ...LEVER, folder: 'drops' }), 'drop');
});

test('a sloped infusion stage is reported as lossy, a flat one is not', () => {
  const flat = fromEs1Wire(LEVER);
  assert.equal(
    describePayloadLoss(flat).filter((m) => m.includes('slope')).length,
    0,
    'the factory lever profile is already flat steps',
  );

  const sloped = fromEs1Wire(LEVER);
  sloped.stages[1] = { ...sloped.stages[1], endPressureBar: 4 };
  assert.ok(describePayloadLoss(sloped).some((m) => m.includes('slope')));
});

test('pre-infusion outside the machine limits is reported', () => {
  const p = fromEs1Wire(LEVER);
  p.stages[0] = { ...p.stages[0], durationS: 240 };
  assert.ok(describePayloadLoss(p).some((m) => m.includes('1-120s')));
});

test('names and notes reach the ES1 as plain ASCII, and the change is said', () => {
  const p = {
    ...fromEs1Wire(LEVER),
    name: 'Finca El Paraíso · Stepped down…',
    description: 'Cooler — 199 °F, for Cecilia’s ½ bag.',
  };
  const out = toEs1Payload(p);
  assert.equal(out.title, 'Finca El Paraiso - Stepped down...');
  assert.equal(out.notes, "Cooler - 199 F, for Cecilia's 1/2 bag.");
  const loss = describePayloadLoss(p);
  assert.ok(loss.some((m) => m.includes('"Finca El Paraiso - Stepped down..."')));
  assert.ok(loss.some((m) => m.includes('notes')));
});

test('notes longer than any Fellow is known to accept are flagged before sending', () => {
  const at = { ...fromEs1Wire(LEVER), description: 'x'.repeat(542) };
  assert.equal(
    describePayloadLoss(at).some((m) => m.includes('limit on notes')),
    false,
    "Fellow's own 542-character notes send without a warning",
  );

  const past = { ...fromEs1Wire(LEVER), description: 'x'.repeat(543) };
  assert.ok(describePayloadLoss(past).some((m) => m.includes('run to 543 characters')));
});

test('plain ASCII names and notes are sent exactly as written, with nothing said', () => {
  const p = {
    ...fromEs1Wire(LEVER),
    name: 'Kenya  light ',
    description: '  Two  spaces\tand a tab ',
  };
  const out = toEs1Payload(p);
  assert.equal(out.title, p.name);
  assert.equal(out.notes, p.description);
  assert.ok(!describePayloadLoss(p).some((m) => m.includes('plain letters')));
});

test('a stand-in that lengthens a name is cut back to the limit, and a name with nothing left still has one', () => {
  assert.equal(toEs1Payload({ ...fromEs1Wire(LEVER), name: '…'.repeat(20) }).title.length, 50);
  assert.equal(toEs1Payload({ ...fromEs1Wire(LEVER), name: '☕' }).title, 'Profile');
  assert.equal(toMachineText('Straße Øl Œuvre'), 'Strasse Ol OEuvre');
});

test('a fractional pre-infusion hold is sent as whole bar, and the loss is said', () => {
  // Predates whole-bar enforcement; Fellow refuses 2.5 outright.
  const p = fromEs1Wire(LEVER);
  p.stages[0] = { ...p.stages[0], pressureBar: 2.5, endPressureBar: 2.5 };
  assert.equal(toEs1Payload(p).preInfusionHoldPressure, 3);
  assert.ok(describePayloadLoss(p).some((m) => m.includes('2.5 bar') && m.includes('3 is sent')));
  assert.ok(
    !describePayloadLoss(fromEs1Wire(LEVER)).some((m) => m.includes('whole bar')),
    'a whole-bar hold says nothing',
  );
});

// Real-account folder spellings, and an unrecognised folder must read as read-only.
test('an unrecognised or missing folder is treated as read-only', () => {
  assert.equal(profileOrigin({ ...CUSTOM, folder: '' }), 'factory');
  assert.equal(profileOrigin({ ...CUSTOM, folder: 'somethingNew' }), 'factory');
  assert.equal(profileOrigin({ ...CUSTOM, folder: undefined as any }), 'factory');
  assert.equal(profileOrigin({ ...CUSTOM, folder: null as any }), 'factory');
});

test('folder matching is case- and whitespace-insensitive', () => {
  // The captured account spells it "Fellow", and has both "drops" and "Drops".
  assert.equal(profileOrigin({ ...LEVER, folder: 'Fellow' }), 'factory');
  assert.equal(profileOrigin({ ...LEVER, folder: 'FELLOW' }), 'factory');
  assert.equal(profileOrigin({ ...LEVER, folder: '  fellow ' }), 'factory');
  assert.equal(profileOrigin({ ...LEVER, folder: 'Drops' }), 'drop');
  assert.equal(profileOrigin({ ...CUSTOM, folder: 'Custom' }), 'custom');
});

test('isDefaultProfile marks a factory profile whatever the folder says', () => {
  assert.equal(profileOrigin({ ...CUSTOM, isDefaultProfile: true }), 'factory');
  assert.equal(profileOrigin({ ...CUSTOM, isDefaultProfile: false }), 'custom');
});

test('only a custom profile is editable', () => {
  assert.equal(isEditable(CUSTOM), true);
  assert.equal(isEditable(LEVER), false);
  assert.equal(isEditable({ ...LEVER, folder: 'Fellow' }), false);
  assert.equal(isEditable({ ...CUSTOM, folder: 'mystery' }), false);
});

test('preserved wire fields survive a round-trip instead of reverting', () => {
  // Transition and declining temperature live on the profile, so they survive without the original.
  const bare = toEs1Payload(fromEs1Wire(CUSTOM));
  assert.equal(bare.transition, 'fast');
  assert.equal(bare.decliningTemp, 'on');
  // adaptive has nowhere on the profile; without the original it is pinned.
  assert.equal(toEs1Payload(fromEs1Wire({ ...CUSTOM, adaptive: true })).adaptive, false);

  const kept = toEs1Payload(fromEs1Wire(CUSTOM), preservedFrom(CUSTOM));
  assert.equal(kept.transition, 'fast');
  assert.equal(kept.decliningTemp, 'on');
  assert.equal(kept.adaptive, CUSTOM.adaptive);
});

test('the transition is read off the wire and onto the profile', () => {
  assert.equal(fromEs1Wire(CUSTOM).transition, 'fast');
  assert.equal(fromEs1Wire(LEVER).transition, 'smooth');
  // Unknown to us: left off, so the preserved original carries it through.
  const odd = { ...CUSTOM, transition: 'gentle' };
  assert.equal(fromEs1Wire(odd).transition, undefined);
  assert.equal(toEs1Payload(fromEs1Wire(odd), preservedFrom(odd)).transition, 'gentle');
});

test('a transition set in the editor wins over the imported original', () => {
  const edited = { ...fromEs1Wire(CUSTOM), transition: 'smooth' as const };
  assert.equal(toEs1Payload(edited, preservedFrom(CUSTOM)).transition, 'smooth');
});

test('a profile with no transition is sent as smooth', () => {
  const { transition: _drop, ...older } = fromEs1Wire(LEVER);
  assert.equal(toEs1Payload(older).transition, 'smooth');
});

test('declining temperature is read off the wire as on or off', () => {
  assert.equal(fromEs1Wire(CUSTOM).decliningTemp, true);
  assert.equal(fromEs1Wire(LEVER).decliningTemp, false);
  // Unknown to us: left off, so the preserved original carries it through.
  const odd = { ...CUSTOM, decliningTemp: 'auto' };
  assert.equal(fromEs1Wire(odd).decliningTemp, undefined);
  assert.equal(toEs1Payload(fromEs1Wire(odd), preservedFrom(odd)).decliningTemp, 'auto');
});

test('declining temperature set in the editor wins over the imported original', () => {
  const edited = { ...fromEs1Wire(CUSTOM), decliningTemp: false };
  assert.equal(toEs1Payload(edited, preservedFrom(CUSTOM)).decliningTemp, 'off');
});

test('a profile with no declining temperature is sent as off', () => {
  const { decliningTemp: _drop, ...older } = fromEs1Wire(CUSTOM);
  assert.equal(toEs1Payload(older).decliningTemp, 'off');
});

test('a preserved original never overrides the folder we write into', () => {
  const kept = toEs1Payload(fromEs1Wire(LEVER), preservedFrom(LEVER));
  assert.equal(kept.folder, 'custom', 'a factory original must not drag its folder along');
});

// Fellow's answer to a payload it will not take: NestJS validation, as on login.
const REJECTED = {
  message: ['temperature must not be greater than 94', 'title must be shorter than 30 characters'],
  error: 'Bad Request',
  statusCode: 400,
};
const SESSION = { email: 'me@example.com', accessToken: 'tok' };

function fellowAnswers(status: number, body: unknown) {
  return mock.method(
    globalThis,
    'fetch',
    async () => new Response(JSON.stringify(body), { status }),
  );
}

test("a rejected push carries Fellow's own reasons and its raw answer", async (t) => {
  const fetch = fellowAnswers(400, REJECTED);
  t.after(() => fetch.mock.restore());

  const result = await liveFellowClient.pushProfile(SESSION, 'FS_1', fromEs1Wire(CUSTOM));
  assert.equal(result.ok, false);
  assert.equal(
    result.message,
    'Fellow rejected the profile (400): temperature must not be greater than 94; title must be shorter than 30 characters',
  );
  assert.deepEqual(result.raw, REJECTED);
});

test('a rejected update is explained the same way as a rejected push', async (t) => {
  const fetch = fellowAnswers(400, REJECTED);
  t.after(() => fetch.mock.restore());

  const result = await liveFellowClient.updateProfile(
    SESSION,
    'FS_1',
    CUSTOM.id,
    fromEs1Wire(CUSTOM),
  );
  assert.equal(result.ok, false);
  assert.match(result.message, /^Fellow rejected the profile \(400\): temperature must not/);
  assert.deepEqual(result.raw, REJECTED);
});

test('a Fellow that cannot be reached is not reported as a rejection', async (t) => {
  const fetch = mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('fetch failed');
  });
  t.after(() => fetch.mock.restore());

  const result = await liveFellowClient.pushProfile(SESSION, 'FS_1', fromEs1Wire(CUSTOM));
  assert.equal(result.message, 'Could not reach Fellow: fetch failed');
});

test('every Fellow request is bounded in time', async (t) => {
  const fetch = fellowAnswers(200, []);
  t.after(() => fetch.mock.restore());

  await liveFellowClient.listProfiles(SESSION, 'FS_1');
  const init = fetch.mock.calls[0].arguments[1] as RequestInit;
  assert.ok(init.signal instanceof AbortSignal);
});

test('a refused token is reported as an expired session on push and update', async (t) => {
  const fetch = fellowAnswers(401, { message: 'Unauthorized', statusCode: 401 });
  t.after(() => fetch.mock.restore());

  const pushed = await liveFellowClient.pushProfile(SESSION, 'FS_1', fromEs1Wire(CUSTOM));
  assert.equal(pushed.ok, false);
  assert.equal(pushed.sessionExpired, true);
  assert.equal(pushed.message, SESSION_EXPIRED_MESSAGE);

  const updated = await liveFellowClient.updateProfile(
    SESSION,
    'FS_1',
    CUSTOM.id,
    fromEs1Wire(CUSTOM),
  );
  assert.equal(updated.sessionExpired, true);
});

test('any other rejection is not mistaken for an expired session', async (t) => {
  const fetch = fellowAnswers(400, REJECTED);
  t.after(() => fetch.mock.restore());

  const result = await liveFellowClient.pushProfile(SESSION, 'FS_1', fromEs1Wire(CUSTOM));
  assert.equal(result.sessionExpired, false);
});

test('a 401 from a read carries the status the routes key off', async (t) => {
  const fetch = fellowAnswers(401, { message: 'Unauthorized' });
  t.after(() => fetch.mock.restore());

  const err = await liveFellowClient.listProfiles(SESSION, 'FS_1').catch((e) => e);
  assert.equal(isSessionExpired(err), true);
  assert.equal(isSessionExpired(new Error('fetch failed')), false);
  assert.equal(isSessionExpired(null), false);
});

test("explainLoginFailure never shows Fellow's raw answer", () => {
  const fellowError = (status: number) =>
    Object.assign(new Error(`Fellow API ${status} on /v1/auth/login: {"message":"..."}`), {
      status,
      body: { shopifyCustomerErrors: [{ code: 'UNIDENTIFIED_CUSTOMER' }] },
    });
  assert.match(explainLoginFailure(fellowError(400)), /email and password didn't work/);
  assert.match(explainLoginFailure(fellowError(401)), /email and password didn't work/);
  assert.match(explainLoginFailure(fellowError(429)), /Too many sign-in attempts/);
  assert.match(explainLoginFailure(fellowError(500)), /couldn't sign you in right now/);
  assert.match(explainLoginFailure(new Error('fetch failed')), /Couldn't reach Fellow/);
  for (const status of [400, 401, 429, 500]) {
    assert.doesNotMatch(
      explainLoginFailure(fellowError(status)),
      /Fellow API|auth\/login|UNIDENTIFIED/,
    );
  }
});

test("infusion stages' placeholder flow is not reported as lost", () => {
  // The editor shows flowLimitMlS only for pre-infusion, so a warning on it could never be cleared.
  assert.ok(!describePayloadLoss(fromEs1Wire(LEVER)).some((m) => /flow ceiling/i.test(m)));
});

test('the profile description goes to Fellow as notes', () => {
  const p = { ...fromEs1Wire(CUSTOM), description: 'Sweeter, longer pre-infusion' };
  assert.equal(toEs1Payload(p).notes, 'Sweeter, longer pre-infusion');
  assert.equal(toEs1Payload({ ...p, description: undefined }).notes, '');
});

// A JWT-shaped token with the given claims; the signature is never checked here.
const jwt = (claims: object) =>
  `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

test('signing in keeps the refresh token Fellow returns', async (t) => {
  const fetch = fellowAnswers(201, { accessToken: 'a1', refreshToken: 'r1' });
  t.after(() => fetch.mock.restore());

  const session = await liveFellowClient.login('me@example.com', 'pw');
  assert.equal(session.refreshToken, 'r1');
});

test('a refresh posts the refresh token to /v2, with the expired access token as bearer', async (t) => {
  const fetch = fellowAnswers(201, { accessToken: 'a2', refreshToken: 'r2' });
  t.after(() => fetch.mock.restore());

  const next = await liveFellowClient.refresh({ ...SESSION, refreshToken: 'r1' });
  const [url, init] = fetch.mock.calls[0].arguments as [string, RequestInit];
  assert.match(url, /\/v2\/auth\/refresh-token$/);
  assert.equal(init.method, 'POST');
  assert.deepEqual(JSON.parse(String(init.body)), { refreshToken: 'r1' });
  // Without it Fellow answers 401 "Invalid access token".
  assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer tok');
  assert.deepEqual(next, { email: SESSION.email, accessToken: 'a2', refreshToken: 'r2' });
});

test('a refresh that returns no new refresh token keeps the old one', async (t) => {
  const fetch = fellowAnswers(201, { accessToken: 'a2' });
  t.after(() => fetch.mock.restore());

  const next = await liveFellowClient.refresh({ ...SESSION, refreshToken: 'r1' });
  assert.equal(next.refreshToken, 'r1');
});

test('a refused refresh carries its status', async (t) => {
  const fetch = fellowAnswers(401, { message: 'Unauthorized' });
  t.after(() => fetch.mock.restore());

  const err = await liveFellowClient.refresh({ ...SESSION, refreshToken: 'r1' }).catch((e) => e);
  assert.equal(isSessionExpired(err), true);
});

test("a token's lifetime is read from its claims, and anything else is null", () => {
  const life = tokenLifetime(jwt({ iat: 1_000, exp: 1_900 }));
  assert.equal(life?.expiresAt.getTime(), 1_900_000);
  assert.equal(life!.expiresAt.getTime() - life!.issuedAt.getTime(), 900_000);
  assert.equal(tokenLifetime('opaque-token'), null);
  assert.equal(tokenLifetime(jwt({ sub: 'x' })), null);
  assert.equal(tokenLifetime(undefined), null);
});

test('a name already on the machine clashes, except the profile being replaced', () => {
  const onMachine = [
    { id: 'f1', title: 'Medium roast' },
    { id: 'f2', title: 'Gone', deletedAt: '2026-01-01' },
  ];
  assert.equal(machineNameClash('Medium roast', onMachine)?.id, 'f1');
  assert.equal(machineNameClash('Medium roast', onMachine, 'f1'), null);
  // Fellow keeps names apart by case, and a deleted profile frees its name.
  assert.equal(machineNameClash('Medium Roast', onMachine), null);
  assert.equal(machineNameClash('Gone', onMachine), null);
});

test('sharing posts to the profile and returns the brew.link Fellow made', async (t) => {
  const fetch = fellowAnswers(201, { link: 'https://brew.link/p/tOgFKQHSPZ/espresso' });
  t.after(() => fetch.mock.restore());

  const link = await liveFellowClient.shareProfile(SESSION, 'FS_1', 'fp_1');
  assert.equal(link, 'https://brew.link/p/tOgFKQHSPZ/espresso');
  const [url, init] = fetch.mock.calls[0]!.arguments as [string, RequestInit];
  assert.match(url, /\/v2\/solo\/devices\/FS_1\/profiles\/fp_1\/share$/);
  assert.equal(init.method, 'POST');
});

test('ids from the route stay inside their path segment', async (t) => {
  const fetch = fellowAnswers(200, []);
  t.after(() => fetch.mock.restore());

  await liveFellowClient.listProfiles(SESSION, 'FS_1/../../../v1/devices');
  const [url] = fetch.mock.calls[0]!.arguments as [string];
  assert.match(url, /\/v2\/solo\/devices\/FS_1%2F..%2F..%2F..%2Fv1%2Fdevices\/profiles$/);
  assert.equal(new URL(url).pathname.split('/').length, 6);
});

test('a share answer that is not a brew.link is refused, not passed on', async (t) => {
  const fetch = fellowAnswers(201, { link: 'https://example.com/p/1' });
  t.after(() => fetch.mock.restore());

  await assert.rejects(
    liveFellowClient.shareProfile(SESSION, 'FS_1', 'fp_1'),
    /without a brew\.link/,
  );
});
