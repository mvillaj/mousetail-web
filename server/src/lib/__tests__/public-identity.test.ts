import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

// rows.ts opens the app's database on import; keep that one in memory too.
process.env.BREWLAB_DB = ':memory:';
const { runMigrations } = await import('../migrate.ts');
const { publicCoffees } = await import('../coffees.ts');
const { savePublicIdentity } = await import('../public-identity.ts');
const { OWNER_COLUMNS, toProfile } = await import('../rows.ts');

function bench() {
  const db = new DatabaseSync(':memory:');
  runMigrations(db);
  for (const [user, name, realName] of [
    ['usr_ada', 'Ada Lovelace', 'Ada Lovelace'],
    ['usr_bob', 'Bob Babbage', 'Bob Babbage'],
    // Signed up with only an email, so the display name is the email prefix.
    ['usr_eve', 'eve.smith', null],
  ]) {
    db.prepare(
      'INSERT INTO users (id, email, display_name, real_name, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(user, `${user}@example.com`, name, realName, '2026-01-01');
  }
  db.prepare(
    'INSERT INTO coffees (id, owner_id, name, roaster, is_public, created_at) VALUES (?, ?, ?, ?, 1, ?)',
  ).run('cof_ada', 'usr_ada', 'Kenya', 'Roaster', '2026-01-01');
  db.prepare(
    'INSERT INTO coffees (id, owner_id, name, roaster, is_public, created_at) VALUES (?, ?, ?, ?, 1, ?)',
  ).run('cof_eve', 'usr_eve', 'Ethiopia', 'Roaster', '2026-01-02');
  db.prepare(
    `INSERT INTO brew_profiles (id, user_id, name, profile, is_public, sync_state, created_at, updated_at)
     VALUES ('prf_ada', 'usr_ada', 'Lever', '{}', 1, 'local', '2026-01-01', '2026-01-01')`,
  ).run();
  return db;
}

const coffeeByline = (db: DatabaseSync, ownerId = 'usr_ada') =>
  publicCoffees(db, undefined, {}).find((c) => c.ownerId === ownerId)?.ownerName;
const profileByline = (db: DatabaseSync) =>
  toProfile(
    db
      .prepare(`SELECT p.*, ${OWNER_COLUMNS} FROM brew_profiles p JOIN users u ON u.id = p.user_id`)
      .get() as Record<string, unknown>,
  ).ownerName;

test('shared coffees and profiles show initials by default, not the real name', () => {
  const db = bench();
  assert.equal(coffeeByline(db), 'A.L.');
  assert.equal(profileByline(db), 'A.L.');
});

test('a username replaces the initials, and the real name shows only once opted in', () => {
  const db = bench();
  assert.deepEqual(
    savePublicIdentity(db, 'usr_ada', { username: 'countess', showRealName: false }),
    { ok: true },
  );
  assert.equal(coffeeByline(db), 'countess');
  assert.equal(profileByline(db), 'countess');

  savePublicIdentity(db, 'usr_ada', { username: 'countess', showRealName: true });
  assert.equal(coffeeByline(db), 'Ada Lovelace');
  assert.equal(profileByline(db), 'Ada Lovelace');
});

test('a username taken in any case is refused and changes nothing', () => {
  const db = bench();
  savePublicIdentity(db, 'usr_ada', { username: 'countess', showRealName: false });
  assert.deepEqual(
    savePublicIdentity(db, 'usr_bob', { username: 'Countess', showRealName: true }),
    { ok: false, status: 409, error: 'That username is taken' },
  );
  const bob = db.prepare('SELECT username, show_real_name FROM users WHERE id = ?').get('usr_bob');
  assert.deepEqual({ ...bob }, { username: null, show_real_name: 0 });
});

test('clearing a username frees it for someone else', () => {
  const db = bench();
  savePublicIdentity(db, 'usr_ada', { username: 'countess', showRealName: false });
  savePublicIdentity(db, 'usr_ada', { username: null, showRealName: false });
  assert.equal(coffeeByline(db), 'A.L.');
  assert.deepEqual(
    savePublicIdentity(db, 'usr_bob', { username: 'countess', showRealName: false }),
    { ok: true },
  );
});

test('a body that fails validation is a 400 with the reason, and changes nothing', () => {
  const db = bench();
  for (const [body, error] of [
    [{ username: 'A.L.', showRealName: false }, "A username can't look like initials"],
    [{ username: 'countess' }, undefined],
    [null, undefined],
  ] as const) {
    const result = savePublicIdentity(db, 'usr_ada', body);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.status, 400);
      if (error) assert.equal(result.error, error);
    }
  }
  assert.equal(coffeeByline(db), 'A.L.');
});

test('an owner with only an email shows a generic label, never the email prefix', () => {
  const db = bench();
  assert.equal(coffeeByline(db, 'usr_eve'), 'A Mousetail brewer');
});

test('showing a real name is refused when there is none, and changes nothing', () => {
  const db = bench();
  assert.deepEqual(savePublicIdentity(db, 'usr_eve', { username: 'eve_s', showRealName: true }), {
    ok: false,
    status: 400,
    error: 'Add a first or last name to show your real name',
  });
  const eve = db.prepare('SELECT username, show_real_name FROM users WHERE id = ?').get('usr_eve');
  assert.deepEqual({ ...eve }, { username: null, show_real_name: 0 });
});

test('saving for an account that no longer exists is a 404, not a crash', () => {
  const db = bench();
  assert.deepEqual(savePublicIdentity(db, 'usr_gone', { username: null, showRealName: false }), {
    ok: false,
    status: 404,
    error: 'Account not found',
  });
});
