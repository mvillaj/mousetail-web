import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

process.env.BREWLAB_DB = ':memory:';
const { runMigrations } = await import('../migrate.ts');
const { nameTakenError, profileNamesOf } = await import('../profile-names.ts');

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
  const add = (id: string, owner: string, name: string) =>
    db
      .prepare(
        `INSERT INTO brew_profiles (id, user_id, name, description, is_public, profile, sync_state, created_at, updated_at)
         VALUES (?, ?, ?, NULL, 0, '{}', 'local', '2026-01-01', '2026-01-01')`,
      )
      .run(id, owner, name);
  add('prf_mine', 'usr_me', 'Medium roast');
  add('prf_theirs', 'usr_them', 'Lever');
  return db;
}

test("a name the user already has is refused, another user's is not", () => {
  const db = bench();
  assert.match(nameTakenError(db, 'usr_me', ' Medium roast ') ?? '', /already have .*Medium roast/);
  assert.equal(nameTakenError(db, 'usr_me', 'Lever'), null);
  assert.match(nameTakenError(db, 'usr_me', 'Medium Roast') ?? '', /already have/);
});

test('a profile keeps its own name when saved again', () => {
  const db = bench();
  assert.equal(nameTakenError(db, 'usr_me', 'Medium roast', 'prf_mine'), null);
  assert.deepEqual(profileNamesOf(db, 'usr_me', 'prf_mine'), []);
});
