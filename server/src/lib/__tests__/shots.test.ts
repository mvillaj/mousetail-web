import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  STOCK_PROFILES,
  newShotSchema,
  shotInputSchema,
  type NewShotInput,
  type ShotInput,
} from '@brewlab/shared';

// rows.ts opens the app's database on import; keep that one in memory too.
process.env.BREWLAB_DB = ':memory:';
const { runMigrations } = await import('../migrate.ts');
const {
  createShot,
  deleteShot,
  listShots,
  removeShotPhoto,
  setShotPhoto,
  setShotPour,
  shotFor,
  shotLimit,
  updateShot,
} = await import('../shots.ts');
const { getPhotoObject } = await import('../photo-store.ts');

const SCALE = JSON.stringify({ kind: 'clicks', min: 0, max: 40, step: 1, unitLabel: 'clicks' });
const calibration = (umPerUnit: number) =>
  JSON.stringify({ umPerUnit, interceptUm: 150, source: 'estimated' });
const limits = (max: number) => JSON.stringify({ tempC: { min: 50, max }, maxPressureBar: 9 });

function bench() {
  const db = new DatabaseSync(':memory:');
  runMigrations(db);
  for (const user of ['usr_me', 'usr_them']) {
    db.prepare('INSERT INTO users (id, email, display_name, created_at) VALUES (?, ?, ?, ?)').run(
      user,
      `${user}@example.com`,
      user,
      '2026-01-01',
    );
  }
  db.prepare(
    'INSERT INTO grinders (id, user_id, name, scale, calibration, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run('grd_me', 'usr_me', 'Grinder', SCALE, calibration(25), '2026-01-01');
  db.prepare(
    'INSERT INTO machines (id, user_id, name, capabilities, limits, is_default, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
  ).run('mch_me', 'usr_me', 'ES1', '{"profiling":"none","cloud":null}', limits(94), '2026-01-01');
  return db;
}

const input = (over: Partial<ShotInput> = {}): ShotInput =>
  shotInputSchema.parse({
    grinderId: 'grd_me',
    machineId: 'mch_me',
    brewedAt: '2026-12-01T08:00:00.000Z',
    grindSetting: 10,
    doseG: 18,
    yieldG: 36,
    shotTimeS: 30,
    brewTempC: 93,
    ...over,
  });

function logged(db: DatabaseSync) {
  const result = createShot(db, 'usr_me', 'sht_1', input());
  assert.ok('shot' in result);
  return result.shot;
}

test('an edit replaces what was written and keeps when the shot was pulled', () => {
  const db = bench();
  logged(db);
  const result = updateShot(
    db,
    'usr_me',
    'sht_1',
    input({
      brewedAt: undefined,
      yieldG: 40,
      shotTimeS: 28,
      tasteBalance: -1,
      rating: 3,
      notes: 'Ran fast',
    }),
  );
  assert.ok(result && 'shot' in result);
  assert.equal(result.shot.yieldG, 40);
  assert.equal(result.shot.shotTimeS, 28);
  assert.equal(result.shot.tasteBalance, -1);
  assert.equal(result.shot.rating, 3);
  assert.equal(result.shot.notes, 'Ran fast');
  assert.equal(result.shot.brewedAt, '2026-12-01T08:00:00.000Z');
});

test("someone else's shot is not found and stays as it was", () => {
  const db = bench();
  logged(db);
  assert.equal(updateShot(db, 'usr_them', 'sht_1', input({ yieldG: 50 })), null);
  assert.equal(updateShot(db, 'usr_me', 'sht_missing', input()), null);
  assert.equal(shotFor(db, 'sht_1', 'usr_me')?.yieldG, 36);
});

test('a grind left alone keeps its frozen microns; a changed grind uses the calibration now', () => {
  const db = bench();
  assert.equal(logged(db).grindMicrons, 400);
  db.prepare('UPDATE grinders SET calibration = ? WHERE id = ?').run(calibration(20), 'grd_me');

  const notesOnly = updateShot(db, 'usr_me', 'sht_1', input({ notes: 'typo fixed' }));
  assert.ok(notesOnly && 'shot' in notesOnly);
  assert.equal(notesOnly.shot.grindMicrons, 400);

  const regrind = updateShot(db, 'usr_me', 'sht_1', input({ grindSetting: 12 }));
  assert.ok(regrind && 'shot' in regrind);
  assert.equal(regrind.shot.grindMicrons, 390);
});

test('a shot logged before its dial was changed can still be edited, but not reground off it', () => {
  const db = bench();
  logged(db);
  const shorter = { kind: 'stepped', min: 0, max: 8, step: 1, unitLabel: 'marks' };
  db.prepare('UPDATE grinders SET scale = ? WHERE id = ?').run(JSON.stringify(shorter), 'grd_me');

  const notesOnly = updateShot(db, 'usr_me', 'sht_1', input({ notes: 'typo fixed' }));
  assert.ok(notesOnly && 'shot' in notesOnly);
  assert.equal(notesOnly.shot.grindSetting, 10);
  assert.equal(notesOnly.shot.grindMicrons, 400);

  const regrind = updateShot(db, 'usr_me', 'sht_1', input({ grindSetting: 9 }));
  assert.ok(regrind && 'error' in regrind);
});

test('a changed grind or temperature is checked; one left alone is not', () => {
  const db = bench();
  logged(db);

  const offScale = updateShot(db, 'usr_me', 'sht_1', input({ grindSetting: 99 }));
  assert.ok(offScale && 'error' in offScale);
  assert.equal(shotFor(db, 'sht_1', 'usr_me')?.grindSetting, 10);

  db.prepare('UPDATE machines SET limits = ? WHERE id = ?').run(limits(90), 'mch_me');
  const sameTemp = updateShot(db, 'usr_me', 'sht_1', input({ rating: 4 }));
  assert.ok(sameTemp && 'shot' in sameTemp);

  const tooHot = updateShot(db, 'usr_me', 'sht_1', input({ brewTempC: 92 }));
  assert.ok(tooHot && 'error' in tooHot);
  assert.match(tooHot.error, /between 122 and 194 °F/);

  db.prepare("UPDATE users SET temp_unit = 'C' WHERE id = 'usr_me'").run();
  const inCelsius = updateShot(db, 'usr_me', 'sht_1', input({ brewTempC: 92 }));
  assert.ok(inCelsius && 'error' in inCelsius);
  assert.match(inCelsius.error, /between 50 and 90 °C/);
});

test('a shot with no machine keeps none when edited; a new one falls back to the bench machine', () => {
  const db = bench();
  const fresh = createShot(db, 'usr_me', 'sht_new', input({ machineId: null }));
  assert.ok('shot' in fresh);
  assert.equal(fresh.shot.machineId, 'mch_me');

  db.prepare('UPDATE shots SET machine_id = NULL WHERE id = ?').run('sht_new');
  const edited = updateShot(db, 'usr_me', 'sht_new', input({ machineId: null, rating: 5 }));
  assert.ok(edited && 'shot' in edited);
  assert.equal(edited.shot.machineId, null);
});

test("a shot can't point at someone else's coffee, profile, grinder or machine", () => {
  const db = bench();
  db.prepare(
    'INSERT INTO coffees (id, owner_id, name, roaster, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run('cof_private', 'usr_them', 'Theirs', 'R', 0, '2026-01-01');
  db.prepare(
    'INSERT INTO coffees (id, owner_id, name, roaster, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run('cof_shared', 'usr_them', 'Shared', 'R', 1, '2026-01-01');
  db.prepare(
    'INSERT INTO grinders (id, user_id, name, scale, calibration, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run('grd_them', 'usr_them', 'Theirs', SCALE, calibration(25), '2026-01-01');
  logged(db);

  const cases: [Partial<ShotInput>, RegExp][] = [
    [{ coffeeId: 'cof_private' }, /coffee/],
    [{ profileId: 'prf_missing' }, /profile/],
    [{ grinderId: 'grd_them' }, /grinder/],
    [{ machineId: 'mch_missing' }, /machine/],
  ];
  for (const [over, said] of cases) {
    const created = createShot(db, 'usr_me', 'sht_x', input(over));
    assert.ok('error' in created && said.test(created.error));
    const edited = updateShot(db, 'usr_me', 'sht_1', input(over));
    assert.ok(edited && 'error' in edited && said.test(edited.error));
  }
  assert.equal(shotFor(db, 'sht_1', 'usr_me')?.grinderId, 'grd_me');

  const shared = updateShot(db, 'usr_me', 'sht_1', input({ coffeeId: 'cof_shared' }));
  assert.ok(shared && 'shot' in shared);

  // Already on the shot, so a later change to the coffee doesn't block editing it.
  db.prepare('UPDATE coffees SET is_public = 0 WHERE id = ?').run('cof_shared');
  const kept = updateShot(db, 'usr_me', 'sht_1', input({ coffeeId: 'cof_shared', rating: 2 }));
  assert.ok(kept && 'shot' in kept);
});

test("a shot carries its profile's ratio and run time, and its coffee's roast", () => {
  const db = bench();
  const darkRoast = STOCK_PROFILES.find((p) => p.name === 'Dark roast');
  assert.ok(darkRoast);
  db.prepare(
    'INSERT INTO brew_profiles (id, user_id, name, profile, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run('prf_dark', 'usr_me', 'Dark roast', JSON.stringify(darkRoast), '2026-01-01', '2026-01-01');
  db.prepare(
    'INSERT INTO coffees (id, owner_id, name, roaster, roast_level, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run('cof_dark', 'usr_me', 'Dark', 'R', 'dark', 0, '2026-01-01');

  const result = createShot(
    db,
    'usr_me',
    'sht_d',
    input({ profileId: 'prf_dark', coffeeId: 'cof_dark' }),
  );
  assert.ok('shot' in result);
  assert.equal(result.shot.profileRatio, 1.5);
  assert.equal(result.shot.profileDurationS, 27);
  assert.equal(result.shot.coffeeRoastLevel, 'dark');

  // A profile whose JSON is broken leaves the shot readable, with no targets.
  db.prepare("UPDATE brew_profiles SET profile = '{not json' WHERE id = ?").run('prf_dark');
  const broken = shotFor(db, 'sht_d', 'usr_me');
  assert.equal(broken?.profileRatio, null);
  assert.equal(broken?.profileDurationS, null);
  assert.equal(broken?.coffeeRoastLevel, 'dark');

  const bare = logged(db);
  assert.equal(bare.profileRatio, null);
  assert.equal(bare.profileDurationS, null);
  assert.equal(bare.coffeeRoastLevel, null);
});

test('a list can stop before a time, for a shot logged after the fact', () => {
  const db = bench();
  for (const [id, day] of [
    ['sht_a', '01'],
    ['sht_b', '02'],
    ['sht_c', '03'],
  ]) {
    assert.ok(
      'shot' in createShot(db, 'usr_me', id, input({ brewedAt: `2026-12-${day}T08:00:00.000Z` })),
    );
  }
  const before = listShots(db, 'usr_me', { before: '2026-12-03T08:00:00.000Z', limit: 1 });
  assert.deepEqual(
    before.map((s) => s.id),
    ['sht_b'],
  );
});

test('only an existing shot of your own is deleted', () => {
  const db = bench();
  logged(db);
  assert.equal(deleteShot(db, 'usr_them', 'sht_1'), false);
  assert.equal(deleteShot(db, 'usr_me', 'sht_1'), true);
  assert.equal(deleteShot(db, 'usr_me', 'sht_1'), false);
});

test('a list limit is a whole number up to 500, else 200', () => {
  assert.equal(shotLimit(undefined), 200);
  assert.equal(shotLimit('abc'), 200);
  assert.equal(shotLimit('0'), 200);
  assert.equal(shotLimit('2.5'), 200);
  assert.equal(shotLimit('1'), 1);
  assert.equal(shotLimit('9000'), 500);
});

const JPEG = { mime: 'image/jpeg' as const, bytes: new Uint8Array([0xff, 0xd8, 0xff, 1]) };
const PNG = {
  mime: 'image/png' as const,
  bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
};
const photoKey = (url: string | null) => url?.split('/').pop() ?? '';
const blobCount = (db: DatabaseSync) =>
  (db.prepare('SELECT COUNT(*) AS n FROM photo_blobs').get() as { n: number }).n;

test('a shot has no pour until one is set, and an edit to the shot keeps it', () => {
  const db = bench();
  const shot = logged(db);
  assert.equal(shot.milkDrink, null);
  assert.equal(shot.latteArt, null);
  assert.equal(shot.photoUrl, null);

  const poured = setShotPour(db, 'usr_me', 'sht_1', { milkDrink: 'flat-white', latteArt: 'tulip' });
  assert.equal(poured?.milkDrink, 'flat-white');
  assert.equal(poured?.latteArt, 'tulip');

  updateShot(db, 'usr_me', 'sht_1', input({ notes: 'Sweet' }));
  assert.equal(shotFor(db, 'sht_1', 'usr_me')?.latteArt, 'tulip');

  const cleared = setShotPour(db, 'usr_me', 'sht_1', { milkDrink: null, latteArt: null });
  assert.equal(cleared?.milkDrink, null);
});

test('a photo replaced or removed takes its stored image with it', () => {
  const db = bench();
  logged(db);
  const first = setShotPhoto(db, 'usr_me', 'sht_1', JPEG)?.photoUrl ?? null;
  assert.match(first ?? '', /^\/api\/photos\/[0-9a-f-]{36}$/);
  assert.equal(getPhotoObject(db, photoKey(first))?.mime, 'image/jpeg');

  const second = setShotPhoto(db, 'usr_me', 'sht_1', PNG)?.photoUrl ?? null;
  assert.notEqual(second, first);
  assert.equal(getPhotoObject(db, photoKey(first)), null);
  assert.equal(getPhotoObject(db, photoKey(second))?.mime, 'image/png');

  assert.equal(removeShotPhoto(db, 'usr_me', 'sht_1')?.photoUrl, null);
  assert.equal(blobCount(db), 0);
});

test('deleting a shot deletes its stored photo', () => {
  const db = bench();
  db.exec('PRAGMA foreign_keys = ON');
  logged(db);
  setShotPhoto(db, 'usr_me', 'sht_1', JPEG);
  assert.equal(deleteShot(db, 'usr_me', 'sht_1'), true);
  assert.equal(blobCount(db), 0);
});

test("nobody can pour on, photograph or strip someone else's shot", () => {
  const db = bench();
  logged(db);
  setShotPhoto(db, 'usr_me', 'sht_1', JPEG);
  assert.equal(setShotPour(db, 'usr_them', 'sht_1', { milkDrink: 'latte', latteArt: null }), null);
  assert.equal(setShotPhoto(db, 'usr_them', 'sht_1', PNG), null);
  assert.equal(removeShotPhoto(db, 'usr_them', 'sht_1'), null);
  assert.equal(deleteShot(db, 'usr_them', 'sht_1'), false);
  const mine = shotFor(db, 'sht_1', 'usr_me');
  assert.equal(mine?.milkDrink, null);
  assert.equal(getPhotoObject(db, photoKey(mine?.photoUrl ?? null))?.mime, 'image/jpeg');
});

const addProfile = (db: DatabaseSync, id: string, name: string) => {
  const profile = STOCK_PROFILES.find((p) => p.name === name);
  assert.ok(profile);
  db.prepare(
    'INSERT INTO brew_profiles (id, user_id, name, profile, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(id, 'usr_me', name, JSON.stringify(profile), '2026-01-01', '2026-01-01');
  return profile;
};

const CURVE = { stepS: 0.25, pourS: 21.7, weightsG: [0, 0.4, 0.9, 36] } as const;

function weighed(db: DatabaseSync, over: Partial<NewShotInput> = {}) {
  const result = createShot(
    db,
    'usr_me',
    'sht_w',
    newShotSchema.parse({ ...input(), curve: CURVE, ...over }),
  );
  assert.ok('shot' in result);
  return result.shot;
}

test("a weighed shot keeps the scale's curve and its profile's pressure, and lists leave them out", () => {
  const db = bench();
  const dark = addProfile(db, 'prf_dark', 'Dark roast');
  const { curve } = weighed(db, { profileId: 'prf_dark' });
  assert.deepEqual(curve?.weightsG, CURVE.weightsG);
  assert.equal(curve?.pourS, 21.7);
  assert.deepEqual(curve?.plan?.stages, dark.stages);

  // The profile is edited, then deleted. The shot keeps what it was pulled with.
  db.prepare("UPDATE brew_profiles SET profile = '{}' WHERE id = 'prf_dark'").run();
  db.prepare("DELETE FROM brew_profiles WHERE id = 'prf_dark'").run();
  assert.deepEqual(shotFor(db, 'sht_w', 'usr_me')?.curve?.plan?.stages, dark.stages);

  const [listed] = listShots(db, 'usr_me', { limit: 10 });
  assert.equal('curve' in listed, false);
  assert.equal(logged(db).curve, null);
});

test('an edit or a pour keeps the curve, and only another profile replaces the pressure', () => {
  const db = bench();
  const dark = addProfile(db, 'prf_dark', 'Dark roast');
  weighed(db, { profileId: 'prf_dark' });
  const other = STOCK_PROFILES.find((p) => p.name !== 'Dark roast');
  assert.ok(other);
  addProfile(db, 'prf_other', other.name);
  db.prepare("UPDATE brew_profiles SET profile = '{}' WHERE id = 'prf_dark'").run();

  const edited = updateShot(db, 'usr_me', 'sht_w', input({ profileId: 'prf_dark', yieldG: 30 }));
  assert.ok(edited && 'shot' in edited);
  assert.deepEqual(edited.shot.curve?.weightsG, CURVE.weightsG);
  assert.deepEqual(edited.shot.curve?.plan?.stages, dark.stages);

  const poured = setShotPour(db, 'usr_me', 'sht_w', { milkDrink: 'latte', latteArt: null });
  assert.deepEqual(poured?.curve, edited.shot.curve);

  const swapped = updateShot(db, 'usr_me', 'sht_w', input({ profileId: 'prf_other' }));
  assert.ok(swapped && 'shot' in swapped);
  assert.deepEqual(swapped.shot.curve?.plan?.stages, other.stages);
  assert.deepEqual(swapped.shot.curve?.weightsG, CURVE.weightsG);

  const cleared = updateShot(db, 'usr_me', 'sht_w', input({ profileId: null }));
  assert.ok(cleared && 'shot' in cleared);
  assert.equal(cleared.shot.curve?.plan, null);
});

test('deleting a weighed shot deletes its curve', () => {
  const db = bench();
  db.exec('PRAGMA foreign_keys = ON');
  weighed(db);
  assert.equal(deleteShot(db, 'usr_me', 'sht_w'), true);
  assert.equal(db.prepare('SELECT 1 FROM shot_curves').get(), undefined);
});
