import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { runMigrations } from '../migrate.ts';

// Rolls 014 back, adds users as they were before it, then applies it again.
function migratedFrom(
  users: [id: string, email: string, displayName: string, showRealName: 0 | 1][],
) {
  const db = new DatabaseSync(':memory:');
  runMigrations(db);
  db.exec(`ALTER TABLE users DROP COLUMN real_name;
           DELETE FROM schema_migrations WHERE version = '014_real_name.sql';`);
  for (const [id, email, displayName, showRealName] of users) {
    db.prepare(
      'INSERT INTO users (id, email, display_name, show_real_name, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(id, email, displayName, showRealName, '2026-01-01');
  }
  runMigrations(db);
  return (id: string) =>
    ({
      ...(db.prepare('SELECT real_name, show_real_name FROM users WHERE id = ?').get(id) as object),
    }) as { real_name: string | null; show_real_name: number };
}

test('014 keeps names but not the email prefix or placeholder, and drops opt-ins with no name', () => {
  const user = migratedFrom([
    ['usr_ada', 'ada@example.com', 'Ada Lovelace', 1],
    ['usr_eve', 'eve.smith@example.com', 'eve.smith', 1],
    ['usr_new', 'user_9@clerk.local', 'Brewer', 0],
    // Named from an email that has since changed.
    ['usr_moved', 'jane@new.example.com', 'jane.doe', 1],
    ['usr_handle', 'sam@example.com', 'sam_42', 1],
    ['usr_emile', 'ez@example.com', 'Émile Zola', 1],
  ]);
  assert.deepEqual(user('usr_ada'), { real_name: 'Ada Lovelace', show_real_name: 1 });
  assert.deepEqual(user('usr_eve'), { real_name: null, show_real_name: 0 });
  assert.deepEqual(user('usr_new'), { real_name: null, show_real_name: 0 });
  assert.deepEqual(user('usr_moved'), { real_name: null, show_real_name: 0 });
  assert.deepEqual(user('usr_handle'), { real_name: null, show_real_name: 0 });
  assert.deepEqual(user('usr_emile'), { real_name: 'Émile Zola', show_real_name: 1 });
});
