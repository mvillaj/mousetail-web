import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  formatTemp,
  grindSettingError,
  settingToMicrons,
  shownTemp,
  type NewShotInput,
  type PourInput,
  type Shot,
  type ShotInput,
} from '@brewlab/shared';
import { bool, inTransaction, nowIso } from './db.ts';
import { deletePhotoObjects, putPhotoObject, type PhotoObject } from './photo-store.ts';
import { required, toGrinder, toMachine, toProfile, toShot, toShotCurve } from './rows.ts';
import { tempUnitOf } from './temp-unit.ts';

// Write rules for shots live here, not in the route, so they can be tested in memory.

const SELECT = `
  SELECT s.*, c.name AS coffee_name, c.roast_level AS coffee_roast_level, g.name AS grinder_name,
    m.name AS machine_name, p.name AS profile_name,
    -- SQLite throws on malformed JSON, so a bad profile MUST NOT take the whole read down with it.
    CASE WHEN json_valid(p.profile) THEN json_extract(p.profile, '$.ratio') END AS profile_ratio,
    CASE WHEN json_valid(p.profile) THEN
      (SELECT SUM(json_extract(st.value, '$.durationS')) FROM json_each(p.profile, '$.stages') st)
    END AS profile_duration_s,
    (SELECT ph.id FROM shot_photos ph WHERE ph.shot_id = s.id) AS photo_id
  FROM shots s
  LEFT JOIN coffees c ON c.id = s.coffee_id
  LEFT JOIN grinders g ON g.id = s.grinder_id
  LEFT JOIN machines m ON m.id = s.machine_id
  LEFT JOIN brew_profiles p ON p.id = s.profile_id
`;

export type ShotWrite = { shot: Shot } | { error: string };

export function shotFor(db: DatabaseSync, shotId: string, userId: string): Shot | null {
  const row = db.prepare(`${SELECT} WHERE s.id = ? AND s.user_id = ?`).get(shotId, userId);
  if (!row) return null;
  const curve = db.prepare('SELECT * FROM shot_curves WHERE shot_id = ?').get(shotId);
  return { ...toShot(row), curve: curve ? toShotCurve(curve) : null };
}

export function listShots(
  db: DatabaseSync,
  userId: string,
  { coffeeId, before, limit }: { coffeeId?: string; before?: string; limit: number },
): Shot[] {
  const clauses = ['s.user_id = ?'];
  const params: string[] = [userId];
  if (coffeeId) {
    clauses.push('s.coffee_id = ?');
    params.push(coffeeId);
  }
  if (before) {
    clauses.push('s.brewed_at < ?');
    params.push(before);
  }
  const rows = db
    .prepare(`${SELECT} WHERE ${clauses.join(' AND ')} ORDER BY s.brewed_at DESC LIMIT ${limit}`)
    .all(...params);
  return rows.map(toShot);
}

// How many shots a list asks for: 200 unless a whole number from 1 to 500 is given.
export function shotLimit(raw: unknown): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? Math.min(500, n) : 200;
}

function ownMachine(db: DatabaseSync, userId: string, machineId: string) {
  const row = db
    .prepare('SELECT * FROM machines WHERE id = ? AND user_id = ?')
    .get(machineId, userId);
  return row ? toMachine(row) : null;
}

// A new shot with no machine is pulled on the bench machine, as the form assumes.
function benchMachine(db: DatabaseSync, userId: string) {
  const row = db
    .prepare(
      'SELECT * FROM machines WHERE user_id = ? ORDER BY is_default DESC, created_at ASC LIMIT 1',
    )
    .get(userId);
  return row ? toMachine(row) : null;
}

type Links = Pick<ShotInput, 'coffeeId' | 'grinderId' | 'machineId' | 'profileId'>;

// A shot may point only at the user's own grinder and machine, and at a coffee or profile that is
// theirs or shared. Ids in `kept` were already on the shot, so they stand as they are.
function linkError(db: DatabaseSync, userId: string, s: Links, kept: Links = {}): string | null {
  const fresh = (key: keyof Links) => s[key] != null && s[key] !== kept[key];
  const found = (sql: string, id: string | null | undefined) =>
    db.prepare(sql).get(id ?? null, userId) != null;
  if (
    fresh('coffeeId') &&
    !found('SELECT 1 FROM coffees WHERE id = ? AND (owner_id = ? OR is_public = 1)', s.coffeeId)
  )
    return 'No such coffee';
  if (
    fresh('profileId') &&
    !found(
      'SELECT 1 FROM brew_profiles WHERE id = ? AND (user_id = ? OR is_public = 1)',
      s.profileId,
    )
  )
    return 'No such profile';
  if (
    fresh('grinderId') &&
    !found('SELECT 1 FROM grinders WHERE id = ? AND user_id = ?', s.grinderId)
  )
    return 'No such grinder';
  if (
    fresh('machineId') &&
    !found('SELECT 1 FROM machines WHERE id = ? AND user_id = ?', s.machineId)
  )
    return 'No such machine';
  return null;
}

// The schema bounds temperature loosely; the real range depends on the machine.
function tempError(
  db: DatabaseSync,
  userId: string,
  machine: ReturnType<typeof ownMachine>,
  brewTempC: number | null | undefined,
) {
  if (!machine || brewTempC == null) return null;
  const { min, max } = machine.limits.tempC;
  if (brewTempC >= min && brewTempC <= max) return null;
  const unit = tempUnitOf(db, userId);
  return `${machine.name} brews between ${shownTemp(min, unit)} and ${formatTemp(max, unit)}`;
}

// Microns are frozen when the grind is written, so a later recalibration doesn't rewrite history.
function micronsFor(
  db: DatabaseSync,
  userId: string,
  grinderId: string | null | undefined,
  grindSetting: number | null | undefined,
): { microns: number | null } | { error: string } {
  if (!grinderId || grindSetting == null) return { microns: null };
  const row = db
    .prepare('SELECT * FROM grinders WHERE id = ? AND user_id = ?')
    .get(grinderId, userId);
  if (!row) return { microns: null };
  const grinder = toGrinder(row);
  const problem = grindSettingError(grinder, grindSetting);
  if (problem) return { error: problem };
  return { microns: Math.round(settingToMicrons(grinder, grindSetting)) };
}

// The pressure a profile asks for, as JSON to keep with a shot. Null without a profile that has any.
function planOf(db: DatabaseSync, profileId: string | null | undefined): string | null {
  if (!profileId) return null;
  const row = db.prepare('SELECT * FROM brew_profiles WHERE id = ?').get(profileId);
  const profile = row ? toProfile(row).profile : null;
  if (!profile?.stages?.length) return null;
  return JSON.stringify({ stages: profile.stages, transition: profile.transition });
}

export function createShot(
  db: DatabaseSync,
  userId: string,
  shotId: string,
  s: NewShotInput,
): ShotWrite {
  const badLink = linkError(db, userId, s);
  if (badLink) return { error: badLink };
  const machine = s.machineId ? ownMachine(db, userId, s.machineId) : benchMachine(db, userId);
  const badTemp = tempError(db, userId, machine, s.brewTempC);
  if (badTemp) return { error: badTemp };
  const grind = micronsFor(db, userId, s.grinderId, s.grindSetting);
  if ('error' in grind) return grind;

  inTransaction(db, () => {
    db.prepare(
      `INSERT INTO shots (id, user_id, coffee_id, grinder_id, machine_id, profile_id, brewed_at, grind_setting, grind_microns,
         dose_g, yield_g, shot_time_s, pre_infusion_s, brew_temp_c, peak_pressure_bar, basket, wdt,
         rating, taste_balance, flavour_notes, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      shotId,
      userId,
      s.coffeeId ?? null,
      s.grinderId ?? null,
      machine?.id ?? null,
      s.profileId ?? null,
      s.brewedAt ?? nowIso(),
      s.grindSetting ?? null,
      grind.microns,
      s.doseG,
      s.yieldG,
      s.shotTimeS,
      s.preInfusionS ?? null,
      s.brewTempC ?? null,
      s.peakPressureBar ?? null,
      s.basket ?? null,
      bool(s.wdt),
      s.rating ?? null,
      s.tasteBalance ?? null,
      JSON.stringify(s.flavourNotes ?? []),
      s.notes ?? null,
      nowIso(),
    );
    if (s.curve)
      db.prepare(
        'INSERT INTO shot_curves (shot_id, step_s, pour_s, weights_g, plan) VALUES (?, ?, ?, ?, ?)',
      ).run(
        shotId,
        s.curve.stepS,
        s.curve.pourS,
        JSON.stringify(s.curve.weightsG),
        planOf(db, s.profileId),
      );
  });
  return { shot: required(shotFor(db, shotId, userId) ?? undefined, 'Shot') };
}

// Replaces what was written about a shot. Null when it isn't this user's.
// A grind or temperature left as it was is kept without a check, so fixing a typo in the notes
// never fails because the grinder or machine was recalibrated since.
export function updateShot(
  db: DatabaseSync,
  userId: string,
  shotId: string,
  s: ShotInput,
): ShotWrite | null {
  const before = shotFor(db, shotId, userId);
  if (!before) return null;

  const badLink = linkError(db, userId, s, before);
  if (badLink) return { error: badLink };
  // No machine stays no machine: the bench default is only for a shot being logged now.
  const machine = s.machineId ? ownMachine(db, userId, s.machineId) : null;
  if (s.brewTempC !== before.brewTempC || (machine?.id ?? null) !== before.machineId) {
    const badTemp = tempError(db, userId, machine, s.brewTempC);
    if (badTemp) return { error: badTemp };
  }

  let microns = before.grindMicrons;
  if (
    (s.grinderId ?? null) !== before.grinderId ||
    (s.grindSetting ?? null) !== before.grindSetting
  ) {
    const grind = micronsFor(db, userId, s.grinderId, s.grindSetting);
    if ('error' in grind) return grind;
    microns = grind.microns;
  }

  inTransaction(db, () => {
    db.prepare(
      `UPDATE shots SET coffee_id = ?, grinder_id = ?, machine_id = ?, profile_id = ?, brewed_at = ?,
         grind_setting = ?, grind_microns = ?, dose_g = ?, yield_g = ?, shot_time_s = ?, pre_infusion_s = ?,
         brew_temp_c = ?, peak_pressure_bar = ?, basket = ?, wdt = ?, rating = ?, taste_balance = ?,
         flavour_notes = ?, notes = ?
       WHERE id = ? AND user_id = ?`,
    ).run(
      s.coffeeId ?? null,
      s.grinderId ?? null,
      s.machineId ?? null,
      s.profileId ?? null,
      s.brewedAt ?? before.brewedAt,
      s.grindSetting ?? null,
      microns,
      s.doseG,
      s.yieldG,
      s.shotTimeS,
      s.preInfusionS ?? null,
      s.brewTempC ?? null,
      s.peakPressureBar ?? null,
      s.basket ?? null,
      bool(s.wdt),
      s.rating ?? null,
      s.tasteBalance ?? null,
      JSON.stringify(s.flavourNotes ?? []),
      s.notes ?? null,
      shotId,
      userId,
    );
    if ((s.profileId ?? null) !== before.profileId)
      db.prepare('UPDATE shot_curves SET plan = ? WHERE shot_id = ?').run(
        planOf(db, s.profileId),
        shotId,
      );
  });
  return { shot: required(shotFor(db, shotId, userId) ?? undefined, 'Shot') };
}

const photoIdsOf = (db: DatabaseSync, shotId: string) =>
  (db.prepare('SELECT id FROM shot_photos WHERE shot_id = ?').all(shotId) as { id: string }[]).map(
    (r) => r.id,
  );

// False when there was no such shot of this user's to delete.
export function deleteShot(db: DatabaseSync, userId: string, shotId: string): boolean {
  if (!shotFor(db, shotId, userId)) return false;
  inTransaction(db, () => {
    deletePhotoObjects(db, photoIdsOf(db, shotId));
    db.prepare('DELETE FROM shots WHERE id = ? AND user_id = ?').run(shotId, userId);
  });
  return true;
}

// Sets the drink and pattern; both null clears them. Null when the shot isn't this user's.
export function setShotPour(
  db: DatabaseSync,
  userId: string,
  shotId: string,
  pour: PourInput,
): Shot | null {
  const changed = db
    .prepare('UPDATE shots SET milk_drink = ?, latte_art = ? WHERE id = ? AND user_id = ?')
    .run(pour.milkDrink, pour.latteArt, shotId, userId).changes;
  return changed > 0 ? shotFor(db, shotId, userId) : null;
}

// Replaces the shot's photo under a new id, so the new URL can be cached forever.
export function setShotPhoto(
  db: DatabaseSync,
  userId: string,
  shotId: string,
  photo: PhotoObject,
): Shot | null {
  if (!shotFor(db, shotId, userId)) return null;
  inTransaction(db, () => {
    deletePhotoObjects(db, photoIdsOf(db, shotId));
    db.prepare('DELETE FROM shot_photos WHERE shot_id = ?').run(shotId);
    const photoId = randomUUID();
    putPhotoObject(db, photoId, photo);
    db.prepare('INSERT INTO shot_photos (id, shot_id, created_at) VALUES (?, ?, ?)').run(
      photoId,
      shotId,
      nowIso(),
    );
  });
  return shotFor(db, shotId, userId);
}

export function removeShotPhoto(db: DatabaseSync, userId: string, shotId: string): Shot | null {
  if (!shotFor(db, shotId, userId)) return null;
  inTransaction(db, () => {
    deletePhotoObjects(db, photoIdsOf(db, shotId));
    db.prepare('DELETE FROM shot_photos WHERE shot_id = ?').run(shotId);
  });
  return shotFor(db, shotId, userId);
}
