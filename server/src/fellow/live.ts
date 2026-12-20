import {
  isTransition,
  PROFILE_NAME_MAX,
  sameProfileName,
  type Es1Profile,
  type FellowDevice,
} from '@brewlab/shared';
import type { FellowClient, FellowSession, PushResult } from './types';

// Reverse-engineered Fellow API: the User-Agent is load-bearing (so server-side only), and espresso lives under /v2/solo, not /devices.

const API_HOST =
  process.env.FELLOW_API_HOST ?? 'https://l8qtmnc692.execute-api.us-west-2.amazonaws.com';

// Same discriminator as classifyDevice, for the paths that only receive an id.
function isEspressoId(deviceId: string): boolean {
  return deviceId.startsWith('FS_');
}

// Brewer routes are /v1; the ES1 is /v2 behind `solo`, the lowercased `deviceType`. Split is by product, not version.
const API = {
  login: '/v1/auth/login',
  // Needs the expired access token as bearer, or Fellow answers 401; returns a new 15-minute token, no new refresh token.
  refresh: '/v2/auth/refresh-token',
  devices: '/v1/devices?dataType=real',
  // Ids arrive from route params; encoding keeps a `../` in one from reaching another Fellow endpoint.
  profiles: (deviceId: string) =>
    isEspressoId(deviceId)
      ? `/v2/solo/devices/${encodeURIComponent(deviceId)}/profiles`
      : `/v1/devices/${encodeURIComponent(deviceId)}/profiles`,
  profile: (deviceId: string, profileId: string) =>
    `${API.profiles(deviceId)}/${encodeURIComponent(profileId)}`,
  profileShare: (deviceId: string, profileId: string) =>
    `${API.profile(deviceId, profileId)}/share`,
} as const;
const BREW_LINK_ORIGIN = 'https://brew.link/';
const USER_AGENT = process.env.FELLOW_USER_AGENT ?? 'Fellow/5 CFNetwork/1568.300.101 Darwin/24.2.0';
const RETRY_STATUS = new Set([408, 500, 501, 502, 503, 504]);
// Per attempt: four attempts plus backoff stay under Cloudflare's 100 s, past which our reason is lost.
const REQUEST_TIMEOUT_MS = 20_000;

async function request<T>(
  path: string,
  init: RequestInit & { token?: string } = {},
  attempt = 0,
): Promise<T> {
  const { token, headers, ...rest } = init;
  const res = await fetch(`${API_HOST}${path}`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': USER_AGENT,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  });

  if (RETRY_STATUS.has(res.status) && attempt < 3) {
    await new Promise((r) => setTimeout(r, 250 * 2 ** attempt));
    return request<T>(path, init, attempt + 1);
  }

  const text = await res.text();
  const body = text ? safeJson(text) : null;
  if (!res.ok) {
    const err = new Error(
      `Fellow API ${res.status} on ${path}: ${typeof body === 'string' ? body : JSON.stringify(body)}`,
    ) as Error & { status: number; body: unknown };
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// ES1 wire format: flat pre-infusion fields, `infusion[]` steps, one ramp. Only folder "custom" is ours; never send `version`.
export interface Es1WireProfile {
  title: string;
  notes: string;
  roasterName?: string | null;
  grindSize: number;
  dose: number;
  ratio: number;
  // Celsius. Not always a clean 0.5 step -- the machine displays Fahrenheit.
  temperature: number;
  adaptive: boolean;
  // "off" | "on" observed.
  decliningTemp: string;
  // "smooth" | "fast" observed.
  transition: string;
  preInfusionEnabled: boolean;
  // 1-9 bar.
  preInfusionHoldPressure: number;
  // 1-6.5 ml/s, 0.1 steps.
  preInfusionFillFlowRate: number;
  // 1-120 s.
  preInfusionDuration: number;
  infusion: { duration: number; pressure: number }[];
  rampDownEnabled: boolean;
  rampDownEndPressure: number | null;
  rampDownDuration: number | null;
  folder: string;
  // Unix seconds at write time. The device record carries the last one applied.
  settingsVersion: number;
}

// Server-managed fields that come back on a read but must not be sent.
export interface Es1WireProfileRead extends Es1WireProfile {
  id: string;
  // True on exactly the factory profiles; stronger than `folder`, which Fellow spells inconsistently.
  isDefaultProfile?: boolean;
  synced?: boolean;
  version?: number;
  deviceId?: string;
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string | null;
  imageUrl?: string;
}

// Held constant: never varied from the app. `adaptive` looks Fellow-authored, not a user control.
const OBSERVED_DEFAULTS = {
  adaptive: false,
  decliningTemp: 'off',
  transition: 'smooth',
} as const;

// The only folder we are entitled to write into.
const CUSTOM_FOLDER = 'custom';

// Captured default. The grind scale is unknown: captured values run 0 to 2 in tenths, and every
// factory profile is 0, which suggests a relative offset rather than an absolute setting.
const DEFAULT_GRIND_SIZE = 2;

// Infusion and ramp-down carry no flow on the wire; assumed when reading a profile back.
const ASSUMED_INFUSION_FLOW_ML_S = 4.5;

// Wire fields our model can't hold; an import replays its original so a write doesn't pin them to OBSERVED_DEFAULTS.
export type PreservedWireFields = Pick<
  Es1WireProfile,
  'adaptive' | 'decliningTemp' | 'transition' | 'roasterName'
>;

export function preservedFrom(
  wire: Es1WireProfileRead | null | undefined,
): PreservedWireFields | null {
  if (!wire) return null;
  return {
    adaptive: wire.adaptive,
    decliningTemp: wire.decliningTemp,
    transition: wire.transition,
    roasterName: wire.roasterName ?? null,
  };
}

// The ES1 draws any character it lacks as a box, so names and notes go as plain ASCII.
// Accents come off their letters; anything with no ASCII stand-in is dropped.
const ASCII_STAND_INS: [RegExp, string][] = [
  [/[\u00b7\u2022\u2013\u2014\u2212]/g, '-'],
  [/\u2026/g, '...'],
  [/\u2044/g, '/'],
  [/[\u2018\u2019]/g, "'"],
  [/[\u201c\u201d]/g, '"'],
  [/\u00df/g, 'ss'],
  [/\u00e6/g, 'ae'],
  [/\u00c6/g, 'AE'],
  [/\u0153/g, 'oe'],
  [/\u0152/g, 'OE'],
  [/\u00f8/g, 'o'],
  [/\u00d8/g, 'O'],
];

const NOT_MACHINE_TEXT = /[^\x20-\x7e\n\t]/;

// Plain ASCII passes untouched, so a profile that sent fine before sends the same.
export function toMachineText(text: string): string {
  if (!NOT_MACHINE_TEXT.test(text)) return text;
  let out = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  for (const [from, to] of ASCII_STAND_INS) out = out.replace(from, to);
  return out
    .replace(/\t/g, ' ')
    .replace(/[^\x20-\x7e\n]/g, '')
    .replace(/ {2,}/g, ' ')
    .trim();
}

// Cut back to the limit if a stand-in made it longer; a name of nothing but dropped characters still needs one.
function machineTitle(name: string): string {
  if (!NOT_MACHINE_TEXT.test(name)) return name;
  return toMachineText(name).slice(0, PROFILE_NAME_MAX).trimEnd() || 'Profile';
}

// A profile on the machine already shown under the name this one would be sent as, other than the one it replaces.
export function machineNameClash(
  name: string,
  onMachine: unknown[],
  replacingId?: string | null,
): Es1WireProfileRead | null {
  const title = machineTitle(name);
  return (
    (onMachine as Es1WireProfileRead[]).find(
      (w) =>
        w &&
        typeof w === 'object' &&
        !w.deletedAt &&
        String(w.id) !== replacingId &&
        typeof w.title === 'string' &&
        sameProfileName(w.title, title),
    ) ?? null
  );
}

export function toEs1Payload(
  profile: Es1Profile,
  preserved?: PreservedWireFields | null,
): Es1WireProfile {
  const preInfusion = profile.stages.find((s) => s.kind === 'preinfusion');
  const rampDown = profile.stages.find((s) => s.kind === 'rampdown');
  const infusion = profile.stages
    .filter((s) => s.kind === 'infusion')
    .map((s) => ({ duration: s.durationS, pressure: s.pressureBar }));

  return {
    title: machineTitle(profile.name),
    notes: toMachineText(profile.description ?? ''),
    grindSize: profile.grindSize ?? DEFAULT_GRIND_SIZE,
    dose: profile.doseG,
    ratio: profile.ratio,
    temperature: profile.brewTempC,
    // Sent even when disabled: otherwise Fellow fills 3 bar / 4.5 ml/s / 5 s over the user's settings.
    preInfusionEnabled: Boolean(preInfusion),
    // Whole bar: Fellow refuses a fraction. describePayloadLoss reports the rounding.
    preInfusionHoldPressure: preInfusion ? Math.round(preInfusion.pressureBar) : 3,
    preInfusionFillFlowRate: preInfusion?.flowLimitMlS ?? 4.5,
    preInfusionDuration: preInfusion?.durationS ?? 5,
    infusion,
    rampDownEnabled: Boolean(rampDown),
    rampDownEndPressure: rampDown?.endPressureBar ?? null,
    rampDownDuration: rampDown?.durationS ?? null,
    folder: CUSTOM_FOLDER,
    settingsVersion: Math.floor(Date.now() / 1000),
    // Defaults first so a preserved original wins.
    ...OBSERVED_DEFAULTS,
    ...(preserved ?? {}),
    // Both are editable, so the profile beats the original.
    ...(profile.transition ? { transition: profile.transition } : {}),
    ...(profile.decliningTemp === undefined
      ? {}
      : { decliningTemp: profile.decliningTemp ? 'on' : 'off' }),
  };
}

// "on" / "off" -> a boolean; anything else is left off for the preserved original to carry.
export function decliningTempFromWire(value: unknown): { decliningTemp?: boolean } {
  return value === 'on' || value === 'off' ? { decliningTemp: value === 'on' } : {};
}

// The ramp-down becomes a stage from the final infusion pressure down to `rampDownEndPressure`.
export function fromEs1Wire(wire: Es1WireProfileRead): Es1Profile {
  const stages: Es1Profile['stages'] = [];

  if (wire.preInfusionEnabled) {
    stages.push({
      id: `${wire.id}-pi`,
      kind: 'preinfusion',
      label: 'Pre-infusion',
      durationS: wire.preInfusionDuration,
      pressureBar: wire.preInfusionHoldPressure,
      endPressureBar: wire.preInfusionHoldPressure,
      flowLimitMlS: wire.preInfusionFillFlowRate,
    });
  }

  const steps = Array.isArray(wire.infusion) ? wire.infusion : [];
  steps.forEach((step, i) => {
    stages.push({
      id: `${wire.id}-in${i}`,
      kind: 'infusion',
      label: steps.length > 1 ? `Infusion ${i + 1}` : 'Infusion',
      durationS: step.duration,
      pressureBar: step.pressure,
      endPressureBar: step.pressure,
      flowLimitMlS: ASSUMED_INFUSION_FLOW_ML_S,
    });
  });

  if (wire.rampDownEnabled && wire.rampDownDuration != null && wire.rampDownEndPressure != null) {
    stages.push({
      id: `${wire.id}-rd`,
      kind: 'rampdown',
      label: 'Ramp down',
      durationS: wire.rampDownDuration,
      pressureBar: steps.at(-1)?.pressure ?? wire.rampDownEndPressure,
      endPressureBar: wire.rampDownEndPressure,
      flowLimitMlS: ASSUMED_INFUSION_FLOW_ML_S,
    });
  }

  return {
    id: wire.id,
    name: wire.title,
    description: wire.notes || undefined,
    doseG: wire.dose,
    ratio: wire.ratio,
    brewTempC: wire.temperature,
    grindSize: wire.grindSize,
    // A value we don't know is left off, so the preserved original carries it.
    ...(isTransition(wire.transition) ? { transition: wire.transition } : {}),
    ...decliningTempFromWire(wire.decliningTemp),
    stages,
  };
}

// Fails closed: an unknown folder reads as factory. Case-insensitive because Fellow's spelling varies.
export function profileOrigin(wire: Es1WireProfileRead): 'factory' | 'drop' | 'custom' {
  if (wire.isDefaultProfile === true) return 'factory';
  const folder = String(wire.folder ?? '')
    .trim()
    .toLowerCase();
  if (folder === 'fellow') return 'factory';
  if (folder === 'drops') return 'drop';
  if (folder === CUSTOM_FOLDER) return 'custom';
  return 'factory';
}

// The longest notes Fellow is known to accept: its own Dark Roast. Its real limit is unpublished.
const FELLOW_NOTES_KNOWN_MAX = 542;

// Only our own profiles may be written in place.
export function isEditable(wire: Es1WireProfileRead): boolean {
  return profileOrigin(wire) === 'custom';
}

// What the machine won't receive. Infusion flowLimitMlS is a placeholder the editor never shows, so it is not reported.
export function describePayloadLoss(profile: Es1Profile): string[] {
  const loss: string[] = [];

  if (NOT_MACHINE_TEXT.test(profile.name)) {
    loss.push(
      `The ES1 shows only plain letters and punctuation, so the name is sent as "${machineTitle(profile.name)}".`,
    );
  }
  if (NOT_MACHINE_TEXT.test(profile.description ?? '')) {
    loss.push(
      'The ES1 shows only plain letters and punctuation, so accents and symbols in the notes are simplified.',
    );
  }
  const notesLength = toMachineText(profile.description ?? '').length;
  if (notesLength > FELLOW_NOTES_KNOWN_MAX) {
    loss.push(
      `Fellow doesn't publish a limit on notes. These run to ${notesLength} characters, past the ${FELLOW_NOTES_KNOWN_MAX} of Fellow's longest own profile, so if Fellow refused the send, shorten them first.`,
    );
  }

  const sloped = profile.stages.filter(
    (s) => s.kind === 'infusion' && s.endPressureBar !== s.pressureBar,
  );
  if (sloped.length) {
    loss.push(
      `${sloped.length} infusion stage(s) slope in pressure. The ES1 takes flat steps, so each is sent at its start pressure — split it into successive flat stages to keep the curve, the way the factory Lever profile does.`,
    );
  }

  if (profile.stages.filter((s) => s.kind === 'rampdown').length > 1) {
    loss.push('The ES1 supports a single ramp-down. Only the first will be sent.');
  }

  const pi = profile.stages.find((s) => s.kind === 'preinfusion');
  if (pi && !Number.isInteger(pi.pressureBar)) {
    loss.push(
      `Pre-infusion holds ${pi.pressureBar} bar; the machine takes whole bar, so ${Math.round(pi.pressureBar)} is sent.`,
    );
  }
  if (pi && (pi.durationS < 1 || pi.durationS > 120)) {
    loss.push(`Pre-infusion is ${pi.durationS}s; the machine accepts 1-120s.`);
  }
  if (pi && (pi.flowLimitMlS < 1 || pi.flowLimitMlS > 6.5)) {
    loss.push(`Pre-infusion fill flow is ${pi.flowLimitMlS} ml/s; the machine accepts 1-6.5.`);
  }

  return loss;
}

// By id prefix (FB_ brewer, FS_ espresso), corroborated by sku and deviceType; anything else is 'unknown', never guessed.
export function classifyDevice(raw: Record<string, unknown>): {
  family: 'espresso' | 'brewer' | 'unknown';
  model: string;
} {
  const id = String(raw.id ?? '');
  const sku = String(raw.sku ?? '');
  const displayName = String(raw.displayName ?? '');
  const deviceType = String(raw.deviceType ?? '');

  const espressoSignals =
    Number(id.startsWith('FS_')) +
    Number(/^1SSE/i.test(sku)) +
    Number(deviceType === 'Solo') +
    Number(/espresso|series\s*1/i.test(displayName));
  const brewerSignals =
    Number(id.startsWith('FB_')) + Number(/^EBRWS/i.test(sku)) + Number(/aiden/i.test(displayName));

  if (espressoSignals >= 2) return { family: 'espresso', model: 'Espresso Series 1' };
  if (brewerSignals >= 2) return { family: 'brewer', model: 'Aiden' };
  return { family: 'unknown', model: sku || deviceType || 'unknown' };
}

function normaliseDevice(raw: Record<string, unknown>): FellowDevice {
  const { family, model } = classifyDevice(raw);
  return {
    id: String(raw.id),
    displayName: (raw.displayName as string) ?? 'Fellow device',
    model,
    family,
    sku: (raw.sku as string) ?? null,
    serialNumber: (raw.serialNumber as string) ?? null,
    firmware: raw.firmwareVersion as string | undefined,
    activeProfileId: (raw.activeProfileId as string) ?? (raw.ibSelectedProfileId as string) ?? null,
    enabledFlags: Array.isArray(raw.enabledFlags) ? (raw.enabledFlags as string[]) : [],
    isConnected: raw.isConnected === true,
    supportsEspressoProfiles: family === 'espresso',
    // Kept verbatim: it is how undocumented fields get discovered.
    raw,
  };
}

// After the route fix, a 404 means something genuinely changed, so say so.
function explainFailure(
  err: Error & { status?: number; body?: unknown },
  deviceId: string,
): string {
  const body = err.body as { message?: unknown } | null | undefined;
  if (err.status === undefined) return `Could not reach Fellow: ${err.message}`;
  const deviceMissing =
    err.status === 404 && /device could not be found/i.test(String(body?.message ?? ''));

  if (deviceMissing && isEspressoId(deviceId)) {
    return (
      `Fellow does not recognise ${deviceId} under /v2/solo. That path came from a capture of ` +
      'the iOS app, so a 404 here means the route moved or the device is registered elsewhere. ' +
      'Re-capture before touching the payload.'
    );
  }
  if (deviceMissing) return `Fellow does not recognise device ${deviceId}.`;
  if (isSessionExpired(err)) return SESSION_EXPIRED_MESSAGE;
  return `Fellow rejected the profile (${err.status}): ${fellowReason(err.body) ?? err.message}`;
}

// Fellow tokens are HS256 JWTs with `iat`/`exp` in seconds; anything else reads as null. Only dates leave here.
export function tokenLifetime(token: string | undefined): {
  issuedAt: Date;
  expiresAt: Date;
} | null {
  const payload = token?.split('.')[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      iat?: unknown;
      exp?: unknown;
    };
    if (typeof claims.iat !== 'number' || typeof claims.exp !== 'number') return null;
    return { issuedAt: new Date(claims.iat * 1000), expiresAt: new Date(claims.exp * 1000) };
  } catch {
    return null;
  }
}

// Names the one fix, which needs only the password: the connection is kept.
export const SESSION_EXPIRED_MESSAGE =
  'Your Fellow sign-in has expired. Enter your Fellow password on the Fellow page to reconnect.';

// A 401 first tries the refresh token (routes/fellow.ts); the password is never kept.
export function isSessionExpired(err: unknown): boolean {
  return (err as { status?: unknown } | null)?.status === 401;
}

// Fellow answers bad credentials with 400 UNIDENTIFIED_CUSTOMER, so any 4xx but 429 reads as bad credentials.
export function explainLoginFailure(err: unknown): string {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status !== 'number') return "Couldn't reach Fellow. Try again in a moment.";
  if (status === 429) return 'Too many sign-in attempts. Wait a few minutes and try again.';
  if (status >= 400 && status < 500) {
    return "That email and password didn't work with Fellow. Check them and try again.";
  }
  return "Fellow couldn't sign you in right now. Try again in a moment.";
}

// Fellow's NestJS validation `message` is a list of complaints or a string.
function fellowReason(body: unknown): string | null {
  const message = (body as { message?: unknown } | null | undefined)?.message;
  if (Array.isArray(message) && message.length) return message.map(String).join('; ');
  if (typeof message === 'string' && message) return message;
  return null;
}

export const liveFellowClient: FellowClient = {
  async login(email, password): Promise<FellowSession> {
    // Access tokens last 15 minutes; the refresh token keeps the connection without the password.
    const body = await request<{ accessToken: string; refreshToken?: string }>(API.login, {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    return {
      email,
      accessToken: body.accessToken,
      ...(body.refreshToken ? { refreshToken: body.refreshToken } : {}),
    };
  },

  async refresh(session) {
    if (!session.refreshToken) throw new Error('No Fellow refresh token to renew with');
    const body = await request<{ accessToken?: string; refreshToken?: string }>(API.refresh, {
      method: 'POST',
      // The expired one: Fellow refuses the refresh without it.
      token: session.accessToken,
      body: JSON.stringify({ refreshToken: session.refreshToken }),
    });
    if (!body?.accessToken) throw new Error('Fellow answered the refresh without a token');
    return {
      email: session.email,
      accessToken: body.accessToken,
      // Kept when Fellow does not rotate it; replaced when it does.
      refreshToken: body.refreshToken ?? session.refreshToken,
    };
  },

  async listDevices(session) {
    const devices = await request<Record<string, unknown>[]>(API.devices, {
      token: session.accessToken,
    });
    return (Array.isArray(devices) ? devices : []).map(normaliseDevice);
  },

  async listProfiles(session, deviceId) {
    const res = await request<unknown>(API.profiles(deviceId), {
      token: session.accessToken,
    });
    return Array.isArray(res) ? res : [res];
  },

  async updateProfile(session, deviceId, fellowProfileId, profile, preserved): Promise<PushResult> {
    const payload = toEs1Payload(profile, preserved);
    try {
      const updated = await request<Record<string, unknown>>(
        API.profile(deviceId, fellowProfileId),
        { method: 'PATCH', token: session.accessToken, body: JSON.stringify(payload) },
      );
      return {
        ok: true,
        fellowProfileId: String(updated?.id ?? fellowProfileId),
        raw: updated,
        message: `Updated "${profile.name}" on the machine.`,
      };
    } catch (err) {
      const e = err as Error & { status?: number; body?: unknown };
      return {
        ok: false,
        raw: e.body ?? String(e),
        message: explainFailure(e, deviceId),
        sessionExpired: isSessionExpired(e),
      };
    }
  },

  async pushProfile(session, deviceId, profile, preserved): Promise<PushResult> {
    const payload = toEs1Payload(profile, preserved);
    try {
      const created = await request<Record<string, unknown>>(API.profiles(deviceId), {
        method: 'POST',
        token: session.accessToken,
        body: JSON.stringify(payload),
      });
      return {
        ok: true,
        fellowProfileId: String(created?.id ?? ''),
        raw: created,
        message: `Pushed "${profile.name}" to Fellow.`,
      };
    } catch (err) {
      const e = err as Error & { status?: number; body?: unknown };
      return {
        ok: false,
        raw: e.body ?? String(e),
        message: explainFailure(e, deviceId),
        sessionExpired: isSessionExpired(e),
      };
    }
  },

  async shareProfile(session, deviceId, fellowProfileId) {
    const body = await request<{ link?: unknown }>(API.profileShare(deviceId, fellowProfileId), {
      method: 'POST',
      token: session.accessToken,
    });
    // Shown to other users as a link and a QR code, so only Fellow's own domain is accepted.
    if (typeof body?.link !== 'string' || !body.link.startsWith(BREW_LINK_ORIGIN)) {
      throw new Error(`Fellow answered the share without a brew.link: ${JSON.stringify(body)}`);
    }
    return body.link;
  },

  async deleteProfile(session, deviceId, fellowProfileId) {
    await request(API.profile(deviceId, fellowProfileId), {
      method: 'DELETE',
      token: session.accessToken,
    });
  },
};
