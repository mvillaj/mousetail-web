import { Router, type Response } from 'express';
import {
  FELLOW_SESSION_EXPIRED,
  fellowConnectSchema,
  fellowOptInSchema,
  type FellowConnectionStatus,
} from '@brewlab/shared';
import { db, jsonCol, nowIso } from '../lib/db';
import { requireAuth, type AuthedRequest } from '../lib/auth';
import { GENERIC_SERVER_ERROR, UPSTREAM_FAILED } from '../lib/http';
import { decryptSecret, encryptionConfigured, encryptSecret } from '../lib/crypto';
import { fellowOptInGate } from '../lib/fellow-opt-in';
import { fellowConnectLimiter } from '../lib/limits';
import { createSessionRenewer, type StoredSession } from '../lib/fellow-session';
import { toProfile } from '../lib/rows';
import { getFellowClient, type FellowSession } from '../fellow/index';
import {
  fromEs1Wire,
  preservedFrom,
  profileOrigin,
  describePayloadLoss,
  explainLoginFailure,
  isSessionExpired,
  SESSION_EXPIRED_MESSAGE,
  tokenLifetime,
  type Es1WireProfileRead,
} from '../fellow/live';
import { id } from '../lib/db';

export const fellowRouter: Router = Router();

fellowRouter.use(requireAuth);

function loadConnection(userId: string) {
  const row = db.prepare('SELECT * FROM fellow_connections WHERE user_id = ?').get(userId) as any;
  if (!row) return null;
  let accessToken: string;
  try {
    accessToken = decryptSecret(row.access_token);
  } catch (err) {
    // An undecryptable credential is not recoverable — a missing key, a rotated
    // key, or a row from before encryption. Report it as disconnected so the UI
    // offers the one action that actually helps, rather than 500ing every read.
    console.error('Could not decrypt the stored Fellow token; treating as disconnected.', err);
    return null;
  }
  const session: FellowSession = { email: row.email, accessToken };
  if (row.refresh_token) {
    try {
      session.refreshToken = decryptSecret(row.refresh_token);
    } catch (err) {
      // Without it the connection still works until the access token runs out.
      console.error('Could not decrypt the stored Fellow refresh token; ignoring it.', err);
    }
  }
  return {
    row,
    session,
    // Expired for good only with nothing left to renew from. A row marked
    // expired that still holds a refresh token gets one more try: it may have
    // been marked by a failure that was not Fellow refusing that token.
    expired: Boolean(row.expired_at) && !session.refreshToken,
    stored: { userId, session, connectedAt: row.connected_at } satisfies StoredSession,
    devices: jsonCol(row.devices, [] as any[]),
  };
}

/**
 * Fellow stopped taking the stored token. The row stays, so the page can ask
 * for the password alone; only the first 401 is timestamped.
 */
function markExpired(stored: StoredSession) {
  // Keyed on connected_at too, so a 401 on the old session never marks a fresh sign-in.
  db.prepare(
    `UPDATE fellow_connections SET expired_at = COALESCE(expired_at, ?)
     WHERE user_id = ? AND connected_at = ?`,
  ).run(nowIso(), stored.userId, stored.connectedAt ?? null);
}

/**
 * Renews the 15-minute access token from the refresh token when Fellow answers
 * 401, and stores both. The log line it writes is how the refresh token's real
 * lifetime gets measured.
 */
const renewer = createSessionRenewer({
  refresh: (session) => getFellowClient().refresh(session),
  // Both are keyed on connected_at as well: a sign-in that landed while the
  // refresh ran owns the row now, and the old session's tokens must not touch it.
  save(stored, session) {
    const { changes } = db
      .prepare(
        `UPDATE fellow_connections SET access_token = ?, refresh_token = ?, expired_at = NULL
         WHERE user_id = ? AND connected_at = ?`,
      )
      .run(
        encryptSecret(session.accessToken),
        session.refreshToken ? encryptSecret(session.refreshToken) : null,
        stored.userId,
        stored.connectedAt ?? null,
      );
    return Number(changes) > 0;
  },
  forget(stored) {
    db.prepare(
      'UPDATE fellow_connections SET refresh_token = NULL WHERE user_id = ? AND connected_at = ?',
    ).run(stored.userId, stored.connectedAt ?? null);
  },
  log: (message) => console.info(message),
});

function sendExpired(res: Response) {
  res
    .status(UPSTREAM_FAILED)
    .json({ error: SESSION_EXPIRED_MESSAGE, code: FELLOW_SESSION_EXPIRED });
}

/**
 * The connection every Fellow-calling route needs. Answers for itself, and
 * returns null, when there is none or its token is already known to be dead:
 * no point sending Fellow a token it has refused.
 */
function requireConnection(userId: string, res: Response) {
  const conn = loadConnection(userId);
  if (!conn) {
    res.status(400).json({ error: 'Connect a Fellow account first' });
    return null;
  }
  if (conn.expired) {
    sendExpired(res);
    return null;
  }
  return conn;
}

/** A Fellow call failed: a refused token ends the session, anything else is passed on. */
function sendFellowFailure(stored: StoredSession, res: Response, err: unknown) {
  if (isSessionExpired(err)) {
    markExpired(stored);
    sendExpired(res);
    return;
  }
  res.status(UPSTREAM_FAILED).json({ error: (err as Error).message });
}

function optedIn(userId: string): boolean {
  const row = db.prepare('SELECT fellow_opt_in_at FROM users WHERE id = ?').get(userId) as
    { fellow_opt_in_at: string | null } | undefined;
  return Boolean(row?.fellow_opt_in_at);
}

function disconnect(userId: string) {
  db.prepare('DELETE FROM fellow_connections WHERE user_id = ?').run(userId);
}

const WARNING =
  'Writes reach your real machine. ' +
  "Fellow's own factory profiles are read-only here: editing one saves a copy into your " +
  'custom folder rather than overwriting it. Flow limits are only sent for pre-infusion.';

/** Ungated: the page needs it to know whether to show the opt-in at all. */
fellowRouter.get('/status', (req: AuthedRequest, res) => {
  if (!optedIn(req.userId!)) {
    const status: FellowConnectionStatus = { optedIn: false, connected: false, devices: [] };
    res.json(status);
    return;
  }
  const conn = loadConnection(req.userId!);
  const status: FellowConnectionStatus = conn
    ? {
        optedIn: true,
        connected: true,
        ...(conn.expired ? { expired: true } : {}),
        email: conn.row.email,
        devices: conn.devices,
        warning: WARNING,
      }
    : { optedIn: true, connected: false, devices: [], warning: WARNING };
  res.json(status);
});

/**
 * The user's acknowledgement that this is experimental, unofficial, and theirs
 * to answer for. The timestamp is the record of it; re-accepting refreshes it.
 */
fellowRouter.post('/opt-in', (req: AuthedRequest, res) => {
  if (!fellowOptInSchema.safeParse(req.body).success) {
    res.status(400).json({ error: 'Tick the box to accept the warning first' });
    return;
  }
  db.prepare('UPDATE users SET fellow_opt_in_at = ? WHERE id = ?').run(nowIso(), req.userId!);
  res.status(204).end();
});

/** Turning it off also drops the stored token: off means nothing is held for Fellow. */
fellowRouter.post('/opt-out', (req: AuthedRequest, res) => {
  db.prepare('UPDATE users SET fellow_opt_in_at = NULL WHERE id = ?').run(req.userId!);
  disconnect(req.userId!);
  res.status(204).end();
});

/** Ungated too: removing a credential should never need permission. */
fellowRouter.post('/disconnect', (req: AuthedRequest, res) => {
  disconnect(req.userId!);
  res.status(204).end();
});

// Everything below talks to Fellow and needs the user's opt-in.
fellowRouter.use(fellowOptInGate(optedIn));

fellowRouter.post('/connect', fellowConnectLimiter, async (req: AuthedRequest, res) => {
  const parsed = fellowConnectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'A Fellow email and password are required' });
    return;
  }
  // Check before the password goes to Fellow: signing in only to fail to store
  // the token wastes a login and leaves the user nothing to act on. The setup
  // detail is in the server's boot warning, not in this response.
  if (!encryptionConfigured()) {
    console.error('Fellow connect refused: BREWLAB_ENCRYPTION_KEY is missing or invalid.');
    res.status(503).json({
      error: "Connecting a Fellow account isn't available right now. Try again later.",
    });
    return;
  }
  const client = getFellowClient();
  let session: FellowSession;
  let devices: Awaited<ReturnType<typeof client.listDevices>>;
  try {
    session = await client.login(parsed.data.email, parsed.data.password);
    devices = await client.listDevices(session);
    const refresh = tokenLifetime(session.refreshToken);
    console.info(
      session.refreshToken
        ? `Fellow sign-in: refresh token ${refresh ? `good until ${refresh.expiresAt.toISOString()}` : 'carries no expiry'}.`
        : 'Fellow sign-in returned no refresh token; the session ends with the access token.',
    );
  } catch (err) {
    // Fellow's raw answer is for the log; the user gets what to do next.
    console.error('Fellow sign-in failed:', (err as Error).message);
    res.status(401).json({ error: explainLoginFailure(err) });
    return;
  }
  try {
    db.prepare(
      `INSERT INTO fellow_connections
         (user_id, mode, email, access_token, refresh_token, devices, connected_at, expired_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
       ON CONFLICT(user_id) DO UPDATE SET mode=excluded.mode, email=excluded.email,
         access_token=excluded.access_token, refresh_token=excluded.refresh_token,
         devices=excluded.devices, connected_at=excluded.connected_at, expired_at=NULL`,
    ).run(
      req.userId!,
      'live',
      session.email,
      encryptSecret(session.accessToken),
      session.refreshToken ? encryptSecret(session.refreshToken) : null,
      JSON.stringify(devices),
      nowIso(),
    );
    const status: FellowConnectionStatus = {
      optedIn: true,
      connected: true,
      email: session.email,
      devices,
      warning: WARNING,
    };
    res.json(status);
  } catch (err) {
    console.error('Could not store the Fellow connection:', err);
    res.status(500).json({ error: GENERIC_SERVER_ERROR });
  }
});

/** Raw device dump — the fastest way to learn what fields the API really returns. */
fellowRouter.get('/devices/:deviceId/profiles', async (req: AuthedRequest, res) => {
  const conn = requireConnection(req.userId!, res);
  if (!conn) return;
  try {
    res.json(
      await renewer.withSession(conn.stored, (session) =>
        getFellowClient().listProfiles(session, req.params.deviceId),
      ),
    );
  } catch (err) {
    sendFellowFailure(conn.stored, res, err);
  }
});

/**
 * The same dump, mapped into something the UI can render: name, where it came
 * from, and whether it is ours to write. The raw variant above stays because it
 * is still the fastest way to see what the API actually returns.
 */
fellowRouter.get('/devices/:deviceId/profiles/parsed', async (req: AuthedRequest, res) => {
  const conn = requireConnection(req.userId!, res);
  if (!conn) return;
  try {
    const raw = (await renewer.withSession(conn.stored, (session) =>
      getFellowClient().listProfiles(session, req.params.deviceId),
    )) as Es1WireProfileRead[];
    res.json(
      raw
        .filter((w) => w && typeof w === 'object' && 'id' in w)
        .map((w) => {
          const origin = profileOrigin(w);
          return {
            remoteId: w.id,
            name: w.title,
            origin,
            editable: origin === 'custom',
            profile: fromEs1Wire(w),
          };
        }),
    );
  } catch (err) {
    sendFellowFailure(conn.stored, res, err);
  }
});

/** Copy a profile off the machine onto the local shelf, origin intact. */
fellowRouter.post('/import/:deviceId/:remoteId', async (req: AuthedRequest, res) => {
  const conn = requireConnection(req.userId!, res);
  if (!conn) return;
  let wire: Es1WireProfileRead | undefined;
  try {
    const raw = (await renewer.withSession(conn.stored, (session) =>
      getFellowClient().listProfiles(session, req.params.deviceId),
    )) as Es1WireProfileRead[];
    wire = raw.find((w) => w && String(w.id) === req.params.remoteId);
  } catch (err) {
    sendFellowFailure(conn.stored, res, err);
    return;
  }
  if (!wire) {
    res.status(404).json({ error: 'No such profile on that device' });
    return;
  }

  const origin = profileOrigin(wire);
  const profile = fromEs1Wire(wire);
  const pid = id('prf');
  const now = nowIso();
  db.prepare(
    `INSERT INTO brew_profiles
       (id, user_id, name, description, is_public, profile, sync_state, fellow_profile_id,
        last_pushed_at, origin, source_device_id, source_wire, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, ?, 'pushed', ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    pid,
    req.userId!,
    profile.name,
    profile.description ?? null,
    JSON.stringify({ ...profile, id: pid }),
    wire.id,
    now,
    origin,
    req.params.deviceId,
    JSON.stringify(wire),
    now,
    now,
  );
  const row = db.prepare('SELECT * FROM brew_profiles WHERE id = ?').get(pid);
  res.status(201).json(toProfile(row as any));
});

fellowRouter.post('/push/:profileId', async (req: AuthedRequest, res) => {
  const conn = requireConnection(req.userId!, res);
  if (!conn) return;
  const row = db
    .prepare('SELECT * FROM brew_profiles WHERE id = ? AND user_id = ?')
    .get(req.params.profileId, req.userId!) as any;
  if (!row) {
    res.status(404).json({ error: 'Profile not found' });
    return;
  }
  // No silent fallback to devices[0]: on a mixed account that is the Aiden, and
  // aiming an espresso profile at a drip brewer is worse than refusing.
  const target = req.body?.deviceId
    ? conn.devices.find((d: any) => d.id === req.body.deviceId)
    : conn.devices.find((d: any) => d.supportsEspressoProfiles);
  if (!target) {
    res.status(400).json({
      error: req.body?.deviceId
        ? `No device ${req.body.deviceId} on that Fellow account`
        : 'No espresso-capable device on that Fellow account',
    });
    return;
  }
  if (!target.supportsEspressoProfiles) {
    res.status(400).json({
      error: `${target.displayName} is a ${target.model} — it cannot accept an espresso profile.`,
    });
    return;
  }
  const deviceId = target.id;

  const record = toProfile(row);
  const sourceWire = jsonCol<Es1WireProfileRead | null>(row.source_wire, null);
  const preserved = preservedFrom(sourceWire);
  const client = getFellowClient();

  // The one decision that matters. Only a profile we created on the machine is
  // updated in place; a factory or Drop import is always written as a new custom
  // profile, leaving the original untouched.
  const updatable = row.origin === 'custom' && row.fellow_profile_id;
  let result: Awaited<ReturnType<typeof client.pushProfile>>;
  try {
    result = await renewer.withSession(
      conn.stored,
      (session) =>
        updatable
          ? client.updateProfile(
              session,
              deviceId,
              row.fellow_profile_id,
              record.profile,
              preserved,
            )
          : client.pushProfile(session, deviceId, record.profile, preserved),
      (r) => Boolean(r.sessionExpired),
    );
  } catch (err) {
    // The refresh itself failed without Fellow refusing it. Nothing was sent.
    const message = (err as Error).message;
    res.status(UPSTREAM_FAILED).json({ ok: false, message, error: message });
    return;
  }

  if (result.ok) {
    // A cloned factory profile is now ours: it points at the new remote copy and
    // becomes editable from here on.
    const nextOrigin = updatable ? row.origin : 'custom';
    db.prepare(
      `UPDATE brew_profiles
         SET sync_state='pushed', fellow_profile_id=?, last_pushed_at=?, origin=?, source_device_id=?
       WHERE id=?`,
    ).run(result.fellowProfileId ?? null, nowIso(), nextOrigin, deviceId, record.id);
  } else if (result.sessionExpired) {
    markExpired(conn.stored);
  } else {
    // The only place Fellow's reason is kept once the response has gone.
    console.warn(`Fellow push failed for ${record.id} on ${deviceId}:`, result.message, result.raw);
  }
  // `error` is what the client's api() surfaces; the rest rides along on the
  // ApiError so the modal can still show Fellow's raw answer and the warnings.
  res.status(result.ok ? 200 : UPSTREAM_FAILED).json({
    ...result,
    ...(result.ok ? {} : { error: result.message }),
    ...(result.sessionExpired ? { code: FELLOW_SESSION_EXPIRED } : {}),
    warnings: describePayloadLoss(record.profile),
  });
});
