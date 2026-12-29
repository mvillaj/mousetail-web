import { Router, type Response } from 'express';
import {
  FELLOW_DRIFTED,
  FELLOW_NAME_TAKEN,
  FELLOW_SESSION_EXPIRED,
  fellowActiveProfileSchema,
  fellowConnectSchema,
  fellowOptInSchema,
  uniqueProfileName,
  type FellowConnectionStatus,
  type FellowDevice,
} from '@brewlab/shared';
import { db, jsonCol, nowIso } from '../lib/db';
import { requireAuth, type AuthedRequest } from '../lib/auth';
import { GENERIC_SERVER_ERROR, UPSTREAM_FAILED } from '../lib/http';
import { decryptSecret, encryptionConfigured, encryptSecret } from '../lib/crypto';
import { fellowOptInGate } from '../lib/fellow-opt-in';
import { fellowConnectLimiter } from '../lib/limits';
import { createSessionRenewer, type StoredSession } from '../lib/fellow-session';
import { profileNamesOf } from '../lib/profile-names';
import {
  adoptMachineCopy,
  checkAgainstMachine,
  copyToReplace,
  defaultPushDevice,
  isListed,
  machineDrift,
  onMachineById,
  ownerOnMachine,
} from '../lib/fellow-drift';
import { recordDeletedCopy, recordMachineListing } from '../lib/machine-state';
import { saveShareLink, shareTarget, type ShareableRow } from '../lib/share-links';
import { required, toProfile } from '../lib/rows';
import { tempUnitOf } from '../lib/temp-unit';
import {
  isSessionExpired,
  profileOrigin,
  tokenLifetime,
  type Es1WireProfileRead,
  type FellowSession,
} from 'fellow-es1';
import { getFellowClient } from '../fellow/index';
import {
  fromEs1Wire,
  machineNameClash,
  preservedFrom,
  describePayloadLoss,
  explainLoginFailure,
  SESSION_EXPIRED_MESSAGE,
} from '../fellow/live';
import { id } from '../lib/db';
import { endFellowSession } from '../lib/fellow-sign-out';
import { logger } from '../lib/logger';

export const fellowRouter: Router = Router();

fellowRouter.use(requireAuth);

type ConnectionRow = {
  access_token: string | null;
  refresh_token: string | null;
  email: string;
  devices: string;
  connected_at: string;
  expired_at: string | null;
};

function loadConnection(userId: string) {
  const row = db.prepare('SELECT * FROM fellow_connections WHERE user_id = ?').get(userId) as
    ConnectionRow | undefined;
  if (!row?.access_token) return null;
  let accessToken: string;
  try {
    accessToken = decryptSecret(row.access_token);
  } catch (err) {
    // Undecryptable means unrecoverable, so report disconnected and offer reconnecting instead of 500ing.
    logger.error(
      { err, userId },
      'Could not decrypt the stored Fellow token; treating as disconnected.',
    );
    return null;
  }
  const session: FellowSession = { email: row.email, accessToken };
  if (row.refresh_token) {
    try {
      session.refreshToken = decryptSecret(row.refresh_token);
    } catch (err) {
      // Without it the connection still works until the access token runs out.
      logger.error(
        { err, userId },
        'Could not decrypt the stored Fellow refresh token; ignoring it.',
      );
    }
  }
  return {
    row,
    session,
    // A row marked expired gets one more try while it holds a refresh token.
    expired: Boolean(row.expired_at) && !session.refreshToken,
    stored: { userId, session, connectedAt: row.connected_at } satisfies StoredSession,
    devices: jsonCol<FellowDevice[]>(row.devices, []),
  };
}

// The row stays so the page can ask for the password alone; only the first 401 is timestamped.
function markExpired(stored: StoredSession) {
  // Keyed on connected_at too, so a 401 on the old session never marks a fresh sign-in.
  db.prepare(
    `UPDATE fellow_connections SET expired_at = COALESCE(expired_at, ?)
     WHERE user_id = ? AND connected_at = ?`,
  ).run(nowIso(), stored.userId, stored.connectedAt ?? null);
}

// Its log line is how the refresh token's real lifetime gets measured.
const renewer = createSessionRenewer({
  refresh: (session) => getFellowClient().refresh(session),
  // Keyed on connected_at: a sign-in that landed during the refresh owns the row now.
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
  log: (message, stored) => logger.info({ userId: stored.userId }, message),
});

function sendExpired(res: Response) {
  res
    .status(UPSTREAM_FAILED)
    .json({ error: SESSION_EXPIRED_MESSAGE, code: FELLOW_SESSION_EXPIRED });
}

// Answers for itself and returns null when there is no live connection.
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

// A Fellow call failed: a refused token ends the session, anything else is passed on.
function sendFellowFailure(stored: StoredSession, res: Response, err: unknown) {
  if (isSessionExpired(err)) {
    markExpired(stored);
    sendExpired(res);
    return;
  }
  res.log.warn({ err }, 'Fellow request failed');
  res.status(UPSTREAM_FAILED).json({ error: (err as Error).message });
}

// Every read of a machine's profiles also refreshes what is known about our copies on it.
async function listMachine(stored: StoredSession, deviceId: string): Promise<unknown[]> {
  const startedAt = nowIso();
  const raw = await renewer.withSession(stored, (session) =>
    getFellowClient().listProfiles(session, deviceId),
  );
  recordMachineListing(db, stored.userId, deviceId, raw, startedAt);
  return raw;
}

// Asked for each time and never stored: it can be changed on the machine itself at any moment.
// Null when Fellow doesn't say, as nothing that shows it depends on it.
async function readActiveProfileId(session: FellowSession, deviceId: string) {
  try {
    const devices = await getFellowClient().listDevices(session);
    return devices.find((d) => d.id === deviceId)?.activeProfileId ?? null;
  } catch (err) {
    if (isSessionExpired(err)) throw err;
    logger.warn({ err }, 'Could not read the active profile');
    return null;
  }
}

function optedIn(userId: string): boolean {
  const row = db.prepare('SELECT fellow_opt_in_at FROM users WHERE id = ?').get(userId) as
    { fellow_opt_in_at: string | null } | undefined;
  return Boolean(row?.fellow_opt_in_at);
}

// Read before the row is deleted or replaced, to sign the session out afterwards.
export function storedFellowSession(userId: string): FellowSession | null {
  return loadConnection(userId)?.session ?? null;
}

export async function signOutOfFellow(userId: string, session: FellowSession | null) {
  if (!session) return;
  const client = getFellowClient();
  await endFellowSession(session, {
    signOut: (s) => client.signOut(s),
    refresh: (s) => client.refresh(s),
    log: (message) => logger.info({ userId }, message),
  });
}

// Our copy goes first, so it is gone whatever Fellow answers.
async function disconnect(userId: string) {
  const session = storedFellowSession(userId);
  db.prepare('DELETE FROM fellow_connections WHERE user_id = ?').run(userId);
  await signOutOfFellow(userId, session);
}

const WARNING =
  'Changes synced to your Fellow account can affect profiles on your ES1. ' +
  'Mousetail checks profile inputs against the known limits of the Fellow app and tells you ' +
  "about anything it can't send as-is. " +
  'Factory profiles and Drops are read-only, with any edits saved as custom copies.';

// Ungated: the page needs it to know whether to show the opt-in at all.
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

// The timestamp records the user's acknowledgement; re-accepting refreshes it.
fellowRouter.post('/opt-in', (req: AuthedRequest, res) => {
  if (!fellowOptInSchema.safeParse(req.body).success) {
    res.status(400).json({ error: 'Tick the box to accept the warning first' });
    return;
  }
  db.prepare('UPDATE users SET fellow_opt_in_at = ? WHERE id = ?').run(nowIso(), req.userId!);
  res.status(204).end();
});

// Turning it off also drops the stored token: off means nothing is held for Fellow.
fellowRouter.post('/opt-out', async (req: AuthedRequest, res, next) => {
  try {
    db.prepare('UPDATE users SET fellow_opt_in_at = NULL WHERE id = ?').run(req.userId!);
    await disconnect(req.userId!);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// Ungated too: removing a credential should never need permission.
fellowRouter.post('/disconnect', async (req: AuthedRequest, res, next) => {
  try {
    await disconnect(req.userId!);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// Everything below talks to Fellow and needs the user's opt-in.
fellowRouter.use(fellowOptInGate(optedIn));

fellowRouter.post('/connect', fellowConnectLimiter, async (req: AuthedRequest, res) => {
  const parsed = fellowConnectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'A Fellow email and password are required' });
    return;
  }
  // Check before the password goes to Fellow; the setup detail is in the boot warning.
  if (!encryptionConfigured()) {
    req.log.error('Fellow connect refused: BREWLAB_ENCRYPTION_KEY is missing or invalid.');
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
    req.log.info(
      session.refreshToken
        ? `Fellow sign-in: refresh token ${refresh ? `good until ${refresh.expiresAt.toISOString()}` : 'carries no expiry'}.`
        : 'Fellow sign-in returned no refresh token; the session ends with the access token.',
    );
  } catch (err) {
    // Fellow's raw answer is for the log; the user gets what to do next.
    req.log.warn({ err }, 'Fellow sign-in failed');
    res.status(401).json({ error: explainLoginFailure(err) });
    return;
  }
  try {
    const replaced = storedFellowSession(req.userId!);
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
    // Not awaited: the new connection is ready, and this never throws.
    void signOutOfFellow(req.userId!, replaced);
    const status: FellowConnectionStatus = {
      optedIn: true,
      connected: true,
      email: session.email,
      devices,
      warning: WARNING,
    };
    res.json(status);
  } catch (err) {
    req.log.error({ err }, 'Could not store the Fellow connection');
    res.status(500).json({ error: GENERIC_SERVER_ERROR });
  }
});

// Raw device dump — the fastest way to learn what fields the API really returns.
fellowRouter.get('/devices/:deviceId/profiles', async (req: AuthedRequest, res) => {
  const conn = requireConnection(req.userId!, res);
  if (!conn) return;
  try {
    res.json(await listMachine(conn.stored, req.params.deviceId));
  } catch (err) {
    sendFellowFailure(conn.stored, res, err);
  }
});

// Mapped for the UI; the raw route above stays as the fastest view of what the API returns.
fellowRouter.get('/devices/:deviceId/profiles/parsed', async (req: AuthedRequest, res) => {
  const conn = requireConnection(req.userId!, res);
  if (!conn) return;
  try {
    const { deviceId } = req.params;
    const startedAt = nowIso();
    const [profiles, activeProfileId] = await renewer.withSession(conn.stored, (session) =>
      Promise.all([
        getFellowClient().listProfiles(session, deviceId),
        readActiveProfileId(session, deviceId),
      ]),
    );
    recordMachineListing(db, conn.stored.userId, deviceId, profiles, startedAt);
    res.json(
      (profiles as Es1WireProfileRead[])
        .filter((w) => w && typeof w === 'object' && 'id' in w)
        .map((w) => {
          const origin = profileOrigin(w);
          return {
            remoteId: w.id,
            name: w.title,
            origin,
            editable: origin === 'custom',
            active: w.id === activeProfileId,
            profile: fromEs1Wire(w),
          };
        }),
    );
  } catch (err) {
    sendFellowFailure(conn.stored, res, err);
  }
});

// Selects a profile on the machine. Any folder: the profile itself isn't written.
fellowRouter.put('/devices/:deviceId/active-profile', async (req: AuthedRequest, res) => {
  const parsed = fellowActiveProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Choose a profile to make active' });
    return;
  }
  const conn = requireConnection(req.userId!, res);
  if (!conn) return;
  const { deviceId } = req.params;
  const { profileId } = parsed.data;
  if (!conn.devices.some((d) => d.id === deviceId && d.supportsEspressoProfiles)) {
    res.status(404).json({ error: 'No such espresso machine on that Fellow account' });
    return;
  }
  try {
    if (!isListed(await listMachine(conn.stored, deviceId), profileId)) {
      res.status(404).json({ error: 'That profile is no longer on the machine.' });
      return;
    }
    await renewer.withSession(conn.stored, (session) =>
      getFellowClient().setActiveProfile(session, deviceId, profileId),
    );
  } catch (err) {
    sendFellowFailure(conn.stored, res, err);
    return;
  }
  res.json({ activeProfileId: profileId });
});

// Copy a profile off the machine onto the local shelf, origin intact.
fellowRouter.post('/import/:deviceId/:remoteId', async (req: AuthedRequest, res) => {
  const conn = requireConnection(req.userId!, res);
  if (!conn) return;
  let wire: Es1WireProfileRead | undefined;
  try {
    const raw = (await listMachine(conn.stored, req.params.deviceId)) as Es1WireProfileRead[];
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
  const fromMachine = fromEs1Wire(wire);
  // Fellow allows a name twice; the shelf doesn't, so a clash is renamed the way Fellow names a copy.
  const name = uniqueProfileName(fromMachine.name, profileNamesOf(db, req.userId!));
  const profile = { ...fromMachine, name };
  // Renamed here, so the machine's copy no longer matches until it is sent again.
  const syncState = name === fromMachine.name ? 'pushed' : 'stale';
  const pid = id('prf');
  const now = nowIso();
  db.prepare(
    `INSERT INTO brew_profiles
       (id, user_id, name, description, is_public, profile, sync_state, fellow_profile_id,
        last_pushed_at, origin, source_device_id, source_wire, synced_wire, machine_state,
        machine_checked_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, 'in_sync', ?, ?, ?)`,
  ).run(
    pid,
    req.userId!,
    profile.name,
    profile.description ?? null,
    JSON.stringify({ ...profile, id: pid }),
    syncState,
    wire.id,
    now,
    origin,
    req.params.deviceId,
    JSON.stringify(wire),
    JSON.stringify(wire),
    now,
    now,
    now,
  );
  const row = db.prepare('SELECT * FROM brew_profiles WHERE id = ?').get(pid);
  res.status(201).json(toProfile(required(row, 'profile')));
});

fellowRouter.post('/push/:profileId', async (req: AuthedRequest, res) => {
  const conn = requireConnection(req.userId!, res);
  if (!conn) return;
  const row = db
    .prepare('SELECT * FROM brew_profiles WHERE id = ? AND user_id = ?')
    .get(req.params.profileId, req.userId!) as
    | {
        origin: string | null;
        fellow_profile_id: string | null;
        source_device_id: string | null;
        source_wire: string | null;
        synced_wire: string | null;
      }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Profile not found' });
    return;
  }
  const target = req.body?.deviceId
    ? conn.devices.find((d) => d.id === req.body.deviceId)
    : defaultPushDevice(row, conn.devices);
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

  // Fellow would take a second profile by the same name; refuse it here instead.
  let onMachine: unknown[];
  try {
    onMachine = await listMachine(conn.stored, deviceId);
  } catch (err) {
    sendFellowFailure(conn.stored, res, err);
    return;
  }
  const replacing = copyToReplace(row, onMachine);
  const clash = machineNameClash(record.profile.name, onMachine, replacing);
  if (clash) {
    const message = `Your ${target.displayName} already has a profile named “${clash.title}” — rename this one first.`;
    res.status(409).json({
      ok: false,
      message,
      error: message,
      code: FELLOW_NAME_TAKEN,
      warnings: [],
    });
    return;
  }

  // A push replaces the machine's copy, so an edit made in the Fellow app since the last sync is surfaced first.
  const drifted =
    replacing && req.body?.overwrite !== true
      ? machineDrift(row.synced_wire, replacing, onMachine, tempUnitOf(db, req.userId!))
      : null;
  if (drifted) {
    const message =
      'This profile was changed in the Fellow app since it was last synced. Sending would replace those changes.';
    res.status(409).json({
      ok: false,
      message,
      error: message,
      code: FELLOW_DRIFTED,
      changes: drifted,
      warnings: [],
    });
    return;
  }

  let result: Awaited<ReturnType<typeof client.pushProfile>>;
  try {
    result = await renewer.withSession(
      conn.stored,
      (session) =>
        replacing
          ? client.updateProfile(session, deviceId, replacing, record.profile, preserved)
          : client.pushProfile(session, deviceId, record.profile, preserved),
      (r) => Boolean(r.sessionExpired),
    );
  } catch (err) {
    // The refresh itself failed without Fellow refusing it. Nothing was sent.
    req.log.warn({ err }, 'Fellow session refresh failed before push');
    const message = (err as Error).message;
    res.status(UPSTREAM_FAILED).json({ ok: false, message, error: message });
    return;
  }

  let active = false;
  if (result.ok) {
    // A cloned factory profile is ours now and editable from here on.
    const nextOrigin = replacing ? row.origin : 'custom';
    db.prepare(
      `UPDATE brew_profiles
         SET sync_state='pushed', fellow_profile_id=?, last_pushed_at=?, origin=?, source_device_id=?,
             share_link=NULL
       WHERE id=?`,
    ).run(result.fellowProfileId ?? null, nowIso(), nextOrigin, deviceId, record.id);
    await recordSyncedWire(conn.stored, record.id, deviceId, result.fellowProfileId, result.raw);
    // A new profile can't be active yet, so only a replaced one is worth asking about.
    if (replacing) active = await isActive(conn.stored, deviceId, replacing);
  } else if (result.sessionExpired) {
    markExpired(conn.stored);
  } else {
    // The only place Fellow's reason is kept once the response has gone.
    req.log.warn({ profileId: record.id, deviceId, reason: result.message }, 'Fellow push failed');
  }
  // `error` is what api() surfaces; the rest rides on ApiError for the modal.
  res.status(result.ok ? 200 : UPSTREAM_FAILED).json({
    ...result,
    // What the client needs to offer making it active, unless it already is.
    ...(result.ok ? { deviceId, active } : { error: result.message }),
    ...(result.sessionExpired ? { code: FELLOW_SESSION_EXPIRED } : {}),
    warnings: describePayloadLoss(record.profile),
  });
});

// The profile is already on the machine, so a failure here only means it is offered as not active.
async function isActive(stored: StoredSession, deviceId: string, fellowProfileId: string) {
  try {
    const active = await renewer.withSession(stored, (session) =>
      readActiveProfileId(session, deviceId),
    );
    return active === fellowProfileId;
  } catch (err) {
    logger.warn({ err, userId: stored.userId }, 'Could not read whether a profile is active');
    return false;
  }
}

// A create or update answers with the whole profile, so that is the baseline for spotting later
// edits in the Fellow app. Should Fellow change its answers, one that doesn't read as the profile
// falls back to reading it off the machine. A failed read only costs the baseline, not the push.
async function recordSyncedWire(
  stored: StoredSession,
  profileId: string,
  deviceId: string,
  fellowProfileId: string | undefined,
  pushAnswer: unknown,
) {
  let wire = onMachineById([pushAnswer], fellowProfileId ?? null);
  if (!wire) {
    try {
      wire = onMachineById(await listMachine(stored, deviceId), fellowProfileId ?? null);
    } catch (err) {
      logger.warn({ err, profileId }, 'Could not read the machine copy back after a push');
    }
  }
  db.prepare(
    'UPDATE brew_profiles SET synced_wire = ?, machine_state = ?, machine_checked_at = ? WHERE id = ?',
  ).run(wire ? JSON.stringify(wire) : null, wire ? 'in_sync' : null, nowIso(), profileId);
}

interface SentRow {
  id: string;
  user_id: string;
  origin: string;
  fellow_profile_id: string;
  source_device_id: string;
  synced_wire: string | null;
}

// A profile of ours that was sent to a machine, with that machine's current listing. Answers for itself when it can't.
async function loadSentProfile(req: AuthedRequest, res: Response) {
  const conn = requireConnection(req.userId!, res);
  if (!conn) return null;
  const row = db
    .prepare('SELECT * FROM brew_profiles WHERE id = ? AND user_id = ?')
    .get(req.params.profileId, req.userId!) as
    | (Omit<SentRow, 'fellow_profile_id' | 'source_device_id'> & {
        fellow_profile_id: string | null;
        source_device_id: string | null;
      })
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Profile not found' });
    return null;
  }
  if (row.origin !== 'custom' || !row.fellow_profile_id || !row.source_device_id) {
    res.status(409).json({ error: 'This profile was never sent to Fellow.' });
    return null;
  }
  try {
    const onMachine = await listMachine(conn.stored, row.source_device_id);
    return { row: row as SentRow, onMachine, stored: conn.stored };
  } catch (err) {
    sendFellowFailure(conn.stored, res, err);
    return null;
  }
}

// Read-only: where the machine's copy stands against the last sync, so the user can look before sending.
fellowRouter.get('/check/:profileId', async (req: AuthedRequest, res) => {
  const sent = await loadSentProfile(req, res);
  if (!sent) return;
  const { source_device_id: deviceId, fellow_profile_id: fellowProfileId } = sent.row;
  const check = checkAgainstMachine(
    sent.row.synced_wire,
    fellowProfileId,
    sent.onMachine,
    tempUnitOf(db, req.userId!),
  );
  if (check.status !== 'in_sync') {
    res.json(check);
    return;
  }
  // Nothing to send, so making it active is what is left to offer, as after a push.
  const active = await isActive(sent.stored, deviceId, fellowProfileId);
  res.json({ ...check, deviceId, fellowProfileId, active });
});

// Fellow's copy replaces the one here: the way out of a drift warning without sending.
fellowRouter.post('/pull/:profileId', async (req: AuthedRequest, res) => {
  const sent = await loadSentProfile(req, res);
  if (!sent) return;
  const wire = onMachineById(sent.onMachine, sent.row.fellow_profile_id);
  if (!wire) {
    res.status(404).json({ error: 'That profile is no longer on the machine.' });
    return;
  }
  adoptMachineCopy(db, sent.row, wire);
  const updated = db.prepare('SELECT * FROM brew_profiles WHERE id = ?').get(sent.row.id);
  res.json(toProfile(required(updated, 'profile')));
});

// Deletes a profile here and on the machine. The machine's copy goes first, so when Fellow refuses,
// nothing is lost here and it can be tried again.
fellowRouter.delete('/profiles/:profileId', async (req: AuthedRequest, res) => {
  const sent = await loadSentProfile(req, res);
  if (!sent) return;
  const { row, onMachine, stored } = sent;
  const owner = ownerOnMachine(onMachine, row.fellow_profile_id);
  if (owner === 'fellow') {
    res.status(409).json({ error: 'Fellow’s own profiles and Drops can’t be deleted from here.' });
    return;
  }
  if (owner === 'unknown') {
    res.status(UPSTREAM_FAILED).json({ error: 'Its list of profiles couldn’t be read.' });
    return;
  }
  if (owner === 'user') {
    try {
      await renewer.withSession(stored, (session) =>
        getFellowClient().deleteProfile(session, row.source_device_id, row.fellow_profile_id),
      );
    } catch (err) {
      sendFellowFailure(stored, res, err);
      return;
    }
  }
  try {
    recordDeletedCopy(db, row.user_id, row.source_device_id, row.fellow_profile_id, nowIso());
    db.prepare('DELETE FROM brew_profiles WHERE id = ? AND user_id = ?').run(row.id, req.userId!);
  } catch (err) {
    // Trying again finds the machine's copy gone and finishes the job here.
    res.log.error({ err }, 'Deleted a profile from Fellow but not from Mousetail');
    res.status(500).json({
      error: 'Deleted from Fellow, but not from Mousetail. Try again to finish deleting it here.',
    });
    return;
  }
  res.status(204).end();
});

// A link that loads the profile in anyone's Fellow app. Kept until the next push, as each call makes a new one.
fellowRouter.post('/share/:profileId', async (req: AuthedRequest, res) => {
  const row = db
    .prepare('SELECT * FROM brew_profiles WHERE id = ? AND user_id = ?')
    .get(req.params.profileId, req.userId!) as
    (ShareableRow & { id: string; share_link: string | null }) | undefined;
  if (!row) {
    res.status(404).json({ error: 'Profile not found' });
    return;
  }
  const target = shareTarget(row);
  if ('refusal' in target) {
    res.status(409).json({ error: target.refusal });
    return;
  }
  // A saved link needs no call to Fellow, so it doesn't need a live session either.
  if (row.share_link) {
    res.json({ shareLink: row.share_link });
    return;
  }
  const conn = requireConnection(req.userId!, res);
  if (!conn) return;
  let shareLink: string;
  try {
    shareLink = await renewer.withSession(conn.stored, (session) =>
      getFellowClient().shareProfile(session, target.deviceId, target.fellowProfileId),
    );
  } catch (err) {
    sendFellowFailure(conn.stored, res, err);
    return;
  }
  if (!saveShareLink(db, row.id, target, shareLink)) {
    res.status(409).json({
      error: 'This profile has changed since it was sent. Send it to Fellow again first.',
    });
    return;
  }
  res.json({ shareLink });
});
