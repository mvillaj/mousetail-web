import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { runMigrations } from '../migrate.ts';
import { deleteClerkUser, mirrorClerkProfile, settleEmailHolder } from '../accounts.ts';

const T = '2026-01-01';

function addUser(db: DatabaseSync, id: string, email: string, clerkSubject: string | null) {
  db.prepare(
    'INSERT INTO users (id, clerk_subject, email, display_name, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(id, clerkSubject, email, id, T);
}

// One row in every table that hangs off a user.
function fillBench(db: DatabaseSync, u: string) {
  const run = (sql: string, ...args: (string | number)[]) => db.prepare(sql).run(...args);
  run(
    `INSERT INTO grinders (id, user_id, name, scale, calibration, created_at) VALUES (?, ?, 'G', '{}', '{}', ?)`,
    `grn_${u}`,
    u,
    T,
  );
  run(
    `INSERT INTO machines (id, user_id, name, capabilities, limits, created_at) VALUES (?, ?, 'M', '{}', '{}', ?)`,
    `mch_${u}`,
    u,
    T,
  );
  run(
    `INSERT INTO coffees (id, owner_id, name, roaster, is_public, created_at) VALUES (?, ?, 'C', 'R', 1, ?)`,
    `cof_${u}`,
    u,
    T,
  );
  run(
    `INSERT INTO coffee_photos (id, coffee_id, created_at) VALUES (?, ?, ?)`,
    `pho_${u}`,
    `cof_${u}`,
    T,
  );
  run(`INSERT INTO photo_blobs (id, mime, bytes) VALUES (?, 'image/png', x'00')`, `pho_${u}`);
  run(
    `INSERT INTO coffee_bags (id, coffee_id, opened_at, finished_at) VALUES (?, ?, ?, ?)`,
    `bag_${u}`,
    `cof_${u}`,
    T,
    T,
  );
  run(
    `INSERT INTO brew_profiles (id, user_id, name, profile, is_public, created_at, updated_at) VALUES (?, ?, 'P', '{}', 1, ?, ?)`,
    `prf_${u}`,
    u,
    T,
    T,
  );
  run(
    `INSERT INTO shots (id, user_id, coffee_id, brewed_at, dose_g, yield_g, shot_time_s, created_at) VALUES (?, ?, ?, ?, 18, 36, 30, ?)`,
    `sht_${u}`,
    u,
    `cof_${u}`,
    T,
    T,
  );
  run(
    `INSERT INTO shot_photos (id, shot_id, created_at) VALUES (?, ?, ?)`,
    `pic_${u}`,
    `sht_${u}`,
    T,
  );
  run(
    `INSERT INTO shot_curves (shot_id, step_s, pour_s, weights_g) VALUES (?, 0.25, 20, '[0,36]')`,
    `sht_${u}`,
  );
  run(`INSERT INTO photo_blobs (id, mime, bytes) VALUES (?, 'image/png', x'00')`, `pic_${u}`);
  run(
    `INSERT INTO fellow_connections (user_id, mode, email, connected_at) VALUES (?, 'live', 'f@example.com', ?)`,
    u,
    T,
  );
  run(
    `INSERT INTO ai_usage (id, user_id, day, route, model, created_at) VALUES (?, ?, ?, 'suggest', 'm', ?)`,
    `ai_${u}`,
    u,
    T,
    T,
  );
}

const userTables = [
  'grinders',
  'machines',
  'coffees',
  'coffee_photos',
  'coffee_bags',
  'brew_profiles',
  'shots',
  'shot_photos',
  'shot_curves',
  // No foreign key, like a bucket: deleteClerkUser removes these itself.
  'photo_blobs',
  'fellow_connections',
  'ai_usage',
];

const count = (db: DatabaseSync, table: string) =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

function bench() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  runMigrations(db);
  return db;
}

test('deleting a user removes their whole bench and leaves others alone', () => {
  const db = bench();
  addUser(db, 'usr_ada', 'ada@example.com', 'user_ada');
  addUser(db, 'usr_bob', 'bob@example.com', 'user_bob');
  fillBench(db, 'usr_ada');
  fillBench(db, 'usr_bob');
  db.prepare(
    `INSERT INTO changelog_entries (id, author_id, title, published_on, created_at, updated_at) VALUES ('chg_1', 'usr_ada', 'Hi', ?, ?, ?)`,
  ).run(T, T, T);

  deleteClerkUser(db, 'user_ada');

  assert.equal(db.prepare('SELECT 1 FROM users WHERE id = ?').get('usr_ada'), undefined);
  for (const table of userTables)
    assert.equal(
      count(db, table),
      table === 'photo_blobs' ? 2 : 1,
      `${table} keeps only Bob's rows`,
    );
  assert.equal(
    (
      db.prepare(`SELECT COUNT(*) AS n FROM photo_blobs WHERE id LIKE '%usr_bob'`).get() as {
        n: number;
      }
    ).n,
    2,
  );
  assert.equal(
    (db.prepare('SELECT author_id FROM changelog_entries').get() as { author_id: null }).author_id,
    null,
  );
});

// A table that references users without CASCADE or SET NULL would make account deletion fail.
test('every reference to users cascades or clears on delete', () => {
  const db = bench();
  const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as {
    name: string;
  }[];
  for (const { name } of tables) {
    const refs = db.prepare(`PRAGMA foreign_key_list(${name})`).all() as {
      table: string;
      on_delete: string;
    }[];
    for (const ref of refs.filter((r) => r.table === 'users')) {
      assert.ok(['CASCADE', 'SET NULL'].includes(ref.on_delete), `${name} blocks user deletion`);
    }
  }
});

const signUp = (emailVerified = true) => ({
  clerkSubject: 'user_new',
  email: 'ada@example.com',
  emailVerified,
});

const row = (db: DatabaseSync, id: string) =>
  db.prepare('SELECT clerk_subject, email FROM users WHERE id = ?').get(id) as
    { clerk_subject: string | null; email: string } | undefined;

test('a verified sign-up takes over a row whose Clerk account is gone, data and all', async () => {
  const db = bench();
  addUser(db, 'usr_old', 'ada@example.com', 'user_gone');
  fillBench(db, 'usr_old');

  await settleEmailHolder(db, signUp(), async () => null);

  assert.equal(row(db, 'usr_old')?.clerk_subject, 'user_new');
  assert.equal(count(db, 'shots'), 1);
});

test('an unverified sign-up cannot take over an orphaned row', async () => {
  const db = bench();
  addUser(db, 'usr_old', 'ada@example.com', 'user_gone');

  await assert.rejects(settleEmailHolder(db, signUp(false), async () => null));
  assert.equal(row(db, 'usr_old')?.clerk_subject, 'user_gone');
});

test('a live account holding a stale email copy takes its current email instead', async () => {
  const db = bench();
  addUser(db, 'usr_old', 'ada@example.com', 'user_live');
  fillBench(db, 'usr_old');

  await settleEmailHolder(db, signUp(), async () => 'ada@new.example.com');

  assert.deepEqual(
    { ...row(db, 'usr_old') },
    {
      clerk_subject: 'user_live',
      email: 'ada@new.example.com',
    },
  );
  assert.equal(count(db, 'shots'), 1);
  addUser(db, 'usr_new', 'ada@example.com', 'user_new');
});

test('a stale email is not moved onto an address another row holds', async () => {
  const db = bench();
  addUser(db, 'usr_old', 'ada@example.com', 'user_live');
  addUser(db, 'usr_other', 'ada@new.example.com', 'user_other');

  await assert.rejects(settleEmailHolder(db, signUp(), async () => 'ada@new.example.com'));
  assert.equal(row(db, 'usr_old')?.email, 'ada@example.com');
});

test('rows without a Clerk subject are never touched, and Clerk is not asked', async () => {
  const db = bench();
  addUser(db, 'usr_demo', 'ada@example.com', null);
  let asked = false;

  await settleEmailHolder(db, signUp(), async () => {
    asked = true;
    return null;
  });

  assert.equal(asked, false);
  assert.equal(row(db, 'usr_demo')?.clerk_subject, null);
});

test('a Clerk failure leaves the holder in place', async () => {
  const db = bench();
  addUser(db, 'usr_old', 'ada@example.com', 'user_old');

  await assert.rejects(
    settleEmailHolder(db, signUp(), async () => {
      throw new Error('Clerk is down');
    }),
  );
  assert.equal(row(db, 'usr_old')?.clerk_subject, 'user_old');
});

test('clearing the real name also clears the opt-in to show it', () => {
  const db = new DatabaseSync(':memory:');
  runMigrations(db);
  db.prepare(
    `INSERT INTO users (id, email, display_name, real_name, show_real_name, created_at)
     VALUES ('usr_ada', 'ada@example.com', 'Ada Lovelace', 'Ada Lovelace', 1, ?)`,
  ).run(T);
  const read = () => ({
    ...(db
      .prepare('SELECT display_name, real_name, show_real_name FROM users WHERE id = ?')
      .get('usr_ada') as object),
  });
  const mirror = (displayName: string, realName: string | null) =>
    mirrorClerkProfile(db, 'usr_ada', { email: 'ada@example.com', displayName, realName });

  mirror('Augusta', 'Augusta');
  assert.deepEqual(read(), { display_name: 'Augusta', real_name: 'Augusta', show_real_name: 1 });

  mirror('ada', null);
  assert.deepEqual(read(), { display_name: 'ada', real_name: null, show_real_name: 0 });

  // A name added later is not shown until the user opts in again.
  mirror('Ada', 'Ada');
  assert.deepEqual(read(), { display_name: 'Ada', real_name: 'Ada', show_real_name: 0 });
});
