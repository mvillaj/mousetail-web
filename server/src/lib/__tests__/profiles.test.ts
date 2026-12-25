import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

// rows.ts opens the app's database on import; keep that one in memory too.
process.env.BREWLAB_DB = ':memory:';
const { runMigrations } = await import('../migrate.ts');
const { profileFor, publicProfiles, publishRefusal } = await import('../profiles.ts');

const MIGRATION = readFileSync(
  new URL('../../../migrations/022_unpublish_fellow_originals.sql', import.meta.url),
  'utf8',
);

const LINK = 'https://brew.link/p/abc';

function bench() {
  const db = new DatabaseSync(':memory:');
  runMigrations(db);
  db.prepare('INSERT INTO users (id, email, display_name, created_at) VALUES (?, ?, ?, ?)').run(
    'usr_them',
    'them@example.com',
    'them',
    '2026-01-01',
  );
  const add = (id: string, isPublic: 0 | 1) =>
    db
      .prepare(
        `INSERT INTO brew_profiles (id, user_id, name, description, is_public, profile, sync_state, share_link,
           source_device_id, fellow_profile_id, last_pushed_at, created_at, updated_at)
         VALUES (?, 'usr_them', ?, NULL, ?, '{}', 'pushed', ?, 'dev_theirs', 'fp_1', '2026-01-02', '2026-01-01', '2026-01-01')`,
      )
      .run(id, id, isPublic, LINK);
  add('prf_shared', 1);
  add('prf_private', 0);
  db.exec("UPDATE brew_profiles SET machine_state = 'changed', machine_checked_at = '2026-01-03'");
  return db;
}

test('only published profiles are listed', () => {
  assert.deepEqual(
    publicProfiles(bench(), 'usr_me').map((p) => p.id),
    ['prf_shared'],
  );
});

test('a signed-in viewer gets the brew.link', () => {
  assert.equal(publicProfiles(bench(), 'usr_me')[0].shareLink, LINK);
});

test('a signed-out viewer does not get the brew.link', () => {
  const [profile] = publicProfiles(bench(), undefined);
  assert.equal(profile.id, 'prf_shared');
  assert.equal(profile.shareLink, null);
});

test("a profile's page shows it to anyone when published", () => {
  const db = bench();
  assert.equal(profileFor(db, 'prf_shared', 'usr_me')?.shareLink, LINK);
  assert.equal(profileFor(db, 'prf_shared', undefined)?.shareLink, null);
});

test("where the owner's machine keeps it is for the owner alone", () => {
  const db = bench();
  for (const viewer of ['usr_me', undefined]) {
    for (const p of [publicProfiles(db, viewer)[0], profileFor(db, 'prf_shared', viewer)]) {
      assert.equal(p?.sourceDeviceId, null);
      assert.equal(p?.fellowProfileId, null);
      assert.equal(p?.lastPushedAt, null);
      assert.equal(p?.machineState, null);
      assert.equal(p?.machineCheckedAt, null);
    }
  }
  const own = profileFor(db, 'prf_shared', 'usr_them');
  assert.equal(own?.sourceDeviceId, 'dev_theirs');
  assert.equal(own?.fellowProfileId, 'fp_1');
  assert.equal(own?.machineState, 'changed');
  assert.equal(own?.machineCheckedAt, '2026-01-03');
});

test('an unpublished profile is only for its owner', () => {
  const db = bench();
  assert.equal(profileFor(db, 'prf_private', 'usr_them')?.id, 'prf_private');
  assert.equal(profileFor(db, 'prf_private', 'usr_me'), null);
  assert.equal(profileFor(db, 'prf_private', undefined), null);
  assert.equal(profileFor(db, 'prf_missing', 'usr_them'), null);
});

test("Fellow's own profiles can't be published, and anything made here can", () => {
  assert.match(publishRefusal('factory') ?? '', /Duplicate it/);
  assert.match(publishRefusal('drop') ?? '', /Duplicate it/);
  assert.equal(publishRefusal('local'), null);
  assert.equal(publishRefusal('custom'), null);
});

test('migration 022 takes published Fellow originals off Explore and leaves the rest', () => {
  const db = bench();
  const add = db.prepare(
    `INSERT INTO brew_profiles (id, user_id, name, is_public, profile, sync_state, origin, created_at, updated_at)
     VALUES (?, 'usr_them', ?, 1, '{}', 'pushed', ?, '2026-01-01', '2026-01-01')`,
  );
  for (const origin of ['factory', 'drop', 'custom', 'local']) add.run(origin, origin, origin);

  db.exec(MIGRATION);

  assert.deepEqual(
    publicProfiles(db, undefined)
      .map((p) => p.id)
      .sort(),
    ['custom', 'local', 'prf_shared'],
  );
});
