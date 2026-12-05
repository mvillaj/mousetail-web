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
  for (const [user, name] of [
    ['usr_ada', 'Ada Lovelace'],
    ['usr_bob', 'Bob Babbage'],
  ]) {
    db.prepare('INSERT INTO users (id, email, display_name, created_at) VALUES (?, ?, ?, ?)').run(
      user,
      `${user}@example.com`,
      name,
      '2026-01-01',
    );
  }
  db.prepare(
    'INSERT INTO coffees (id, owner_id, name, roaster, is_public, created_at) VALUES (?, ?, ?, ?, 1, ?)',
  ).run('cof_ada', 'usr_ada', 'Kenya', 'Roaster', '2026-01-01');
  db.prepare(
    `INSERT INTO brew_profiles (id, user_id, name, profile, is_public, sync_state, created_at, updated_at)
     VALUES ('prf_ada', 'usr_ada', 'Lever', '{}', 1, 'local', '2026-01-01', '2026-01-01')`,
  ).run();
  return db;
}

const coffeeByline = (db: DatabaseSync) => publicCoffees(db, undefined, {})[0].ownerName;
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
