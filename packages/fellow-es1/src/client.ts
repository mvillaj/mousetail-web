import { isEspressoDeviceId, normaliseDevice, type FellowDevice } from './devices.ts';
import type { Es1WireProfile } from './wire.ts';

// Reverse-engineered Fellow API: espresso lives under /v2/solo, not /devices.

const DEFAULT_HOST = 'https://l8qtmnc692.execute-api.us-west-2.amazonaws.com';

// Brewer routes are /v1; the ES1 is /v2 behind `solo`, the lowercased `deviceType`. Split is by product, not version.
const API = {
  login: '/v1/auth/login',
  // Needs the expired access token as bearer, or Fellow answers 401; returns a new 15-minute token, no new refresh token.
  refresh: '/v2/auth/refresh-token',
  // Ends one session: its refresh token stops working, other sign-ins carry on. The access token lives out its 15 minutes.
  signOut: '/v2/auth/sign-out',
  devices: '/v1/devices?dataType=real',
  // Ids may come from untrusted input; encoding keeps a `../` in one from reaching another Fellow endpoint.
  profiles: (deviceId: string) =>
    isEspressoDeviceId(deviceId)
      ? `/v2/solo/devices/${encodeURIComponent(deviceId)}/profiles`
      : `/v1/devices/${encodeURIComponent(deviceId)}/profiles`,
  profile: (deviceId: string, profileId: string) =>
    `${API.profiles(deviceId)}/${encodeURIComponent(profileId)}`,
  profileShare: (deviceId: string, profileId: string) =>
    `${API.profile(deviceId, profileId)}/share`,
  activeProfile: (deviceId: string) =>
    `/v2/solo/devices/${encodeURIComponent(deviceId)}/active-profile`,
} as const;
const BREW_LINK_ORIGIN = 'https://brew.link/';
const RETRY_STATUS = new Set([408, 500, 501, 502, 503, 504]);
// Per attempt: four attempts plus backoff stay under Cloudflare's 100 s.
const DEFAULT_TIMEOUT_MS = 20_000;

export interface FellowSession {
  email: string;
  accessToken: string;
  // Renews the access token without the password.
  refreshToken?: string;
}

export interface FellowClientOptions {
  // Fellow's API is picky about the User-Agent. No default is shipped: the caller chooses what to send.
  userAgent: string;
  // An empty value means the default; a trailing slash is dropped.
  host?: string;
  // Defaults to the global fetch, looked up on each request.
  fetch?: typeof fetch;
  timeoutMs?: number;
}

// Fellow's NestJS validation `message` is a list of complaints or a string.
function reasonIn(body: unknown): string | null {
  const message = (body as { message?: unknown } | null | undefined)?.message;
  if (Array.isArray(message) && message.length) return message.map(String).join('; ');
  if (typeof message === 'string' && message) return message;
  return null;
}

// Fellow answered with a non-2xx status. Network failures and timeouts are thrown as they come.
export class FellowApiError extends Error {
  readonly status: number;
  readonly path: string;
  // Private, so logging the error leaves it out: Fellow's refusals can carry a refreshToken.
  readonly #body: unknown;

  constructor(status: number, path: string, body: unknown) {
    const reason = reasonIn(body);
    super(`Fellow API ${status} on ${path}${reason ? `: ${reason}` : ''}`);
    this.name = 'FellowApiError';
    this.status = status;
    this.path = path;
    this.#body = body;
  }

  // Fellow's whole answer. It MUST NOT be logged or shown.
  get body(): unknown {
    return this.#body;
  }

  get reason(): string | null {
    return reasonIn(this.#body);
  }
}

// Fellow refused the access token.
export function isSessionExpired(err: unknown): boolean {
  return (err as { status?: unknown } | null)?.status === 401;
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

// Fellow orders writes by this: Unix seconds, on the caller's clock.
function settingsVersionNow(): number {
  return Math.floor(Date.now() / 1000);
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// Stateless: every call takes the session, so one client serves many accounts and no password is kept.
export interface FellowClient {
  // Access tokens last 15 minutes; keep the refresh token to renew without the password.
  login(email: string, password: string): Promise<FellowSession>;
  // A new access token (and the refresh token to use next) from the session's refresh token.
  refresh(session: FellowSession): Promise<FellowSession>;
  // Revokes this session's refresh token. Needs a live access token: on a 401, refresh and call it again.
  signOut(session: FellowSession): Promise<void>;
  listDevices(session: FellowSession): Promise<FellowDevice[]>;
  // Unvalidated: Fellow's answer as it came.
  listProfiles(session: FellowSession, deviceId: string): Promise<unknown[]>;
  // Lands in whatever `folder` the payload names; only "custom" is safe to write.
  createProfile(
    session: FellowSession,
    deviceId: string,
    payload: Es1WireProfile,
  ): Promise<Record<string, unknown>>;
  // Callers MUST first establish the target is theirs to write (`isEditable`).
  updateProfile(
    session: FellowSession,
    deviceId: string,
    profileId: string,
    payload: Es1WireProfile,
  ): Promise<Record<string, unknown>>;
  // A new brew.link for the machine's copy on every call.
  shareProfile(session: FellowSession, deviceId: string, profileId: string): Promise<string>;
  deleteProfile(session: FellowSession, deviceId: string, profileId: string): Promise<void>;
  // Selects a profile on the machine, factory and Drops included. ES1 only.
  setActiveProfile(session: FellowSession, deviceId: string, profileId: string): Promise<void>;
}

export function createFellowClient(options: FellowClientOptions): FellowClient {
  let host = options.host || DEFAULT_HOST;
  while (host.endsWith('/')) host = host.slice(0, -1);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function request<T>(
    path: string,
    init: RequestInit & { token?: string } = {},
    attempt = 0,
  ): Promise<T> {
    const { token, headers, ...rest } = init;
    const res = await (options.fetch ?? fetch)(`${host}${path}`, {
      signal: AbortSignal.timeout(timeoutMs),
      ...rest,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': options.userAgent,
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
    if (!res.ok) throw new FellowApiError(res.status, path, body);
    return body as T;
  }

  return {
    async login(email, password) {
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

    async signOut(session) {
      await request(API.signOut, {
        method: 'POST',
        token: session.accessToken,
        body: JSON.stringify(session.refreshToken ? { refreshToken: session.refreshToken } : {}),
      });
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

    createProfile(session, deviceId, payload) {
      return request<Record<string, unknown>>(API.profiles(deviceId), {
        method: 'POST',
        token: session.accessToken,
        body: JSON.stringify(payload),
      });
    },

    updateProfile(session, deviceId, profileId, payload) {
      return request<Record<string, unknown>>(API.profile(deviceId, profileId), {
        method: 'PATCH',
        token: session.accessToken,
        body: JSON.stringify(payload),
      });
    },

    async shareProfile(session, deviceId, profileId) {
      const body = await request<{ link?: unknown }>(API.profileShare(deviceId, profileId), {
        method: 'POST',
        token: session.accessToken,
      });
      // Likely shown to other people as a link, so only Fellow's own domain is accepted.
      if (typeof body?.link !== 'string' || !body.link.startsWith(BREW_LINK_ORIGIN)) {
        throw new Error('Fellow answered the share without a brew.link');
      }
      return body.link;
    },

    async deleteProfile(session, deviceId, profileId) {
      await request(API.profile(deviceId, profileId), {
        method: 'DELETE',
        token: session.accessToken,
        // The ES1 route is reported to answer 400 without it; the brewer's is only known to take no body.
        ...(isEspressoDeviceId(deviceId)
          ? { body: JSON.stringify({ settingsVersion: settingsVersionNow() }) }
          : {}),
      });
    },

    async setActiveProfile(session, deviceId, profileId) {
      if (!isEspressoDeviceId(deviceId)) {
        throw new Error('Only an ES1 can have its active profile set');
      }
      await request(API.activeProfile(deviceId), {
        method: 'PATCH',
        token: session.accessToken,
        body: JSON.stringify({ profileId, settingsVersion: settingsVersionNow() }),
      });
    },
  };
}
