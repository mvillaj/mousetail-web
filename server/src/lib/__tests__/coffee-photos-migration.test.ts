import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { runMigrations } from '../migrate.ts';

// Rolls 016 back, stores coffee photos as they were before it, then applies it again.
test('016 moves each coffee photo into the photo store under the id its URL already uses', () => {
  const db = new DatabaseSync(':memory:');
  runMigrations(db);
  db.exec(`ALTER TABLE coffee_photos ADD COLUMN mime TEXT;
           ALTER TABLE coffee_photos ADD COLUMN bytes BLOB;
           DELETE FROM schema_migrations WHERE version = '016_coffee_photos_to_store.sql';`);
  db.prepare('INSERT INTO users (id, email, display_name, created_at) VALUES (?, ?, ?, ?)').run(
    'usr_1',
    'a@example.com',
    'A',
    '2026-01-01',
  );
  for (const [coffee, photo, mime, bytes] of [
    ['cof_a', 'pho_a', 'image/jpeg', new Uint8Array([0xff, 0xd8, 0xff])],
    ['cof_b', 'pho_b', 'image/png', new Uint8Array([0x89, 0x50])],
  ] as const) {
    db.prepare(
      'INSERT INTO coffees (id, owner_id, name, roaster, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(coffee, 'usr_1', coffee, 'R', '2026-01-01');
    db.prepare(
      'INSERT INTO coffee_photos (id, coffee_id, mime, bytes, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(photo, coffee, mime, bytes, '2026-01-01');
  }

  runMigrations(db);

  const blobs = db.prepare('SELECT id, mime, bytes FROM photo_blobs ORDER BY id').all() as {
    id: string;
    mime: string;
    bytes: Uint8Array;
  }[];
  assert.deepEqual(
    blobs.map((b) => [b.id, b.mime, [...b.bytes]]),
    [
      ['pho_a', 'image/jpeg', [0xff, 0xd8, 0xff]],
      ['pho_b', 'image/png', [0x89, 0x50]],
    ],
  );
  const columns = (db.prepare('PRAGMA table_info(coffee_photos)').all() as { name: string }[]).map(
    (c) => c.name,
  );
  assert.deepEqual(columns, ['id', 'coffee_id', 'created_at']);
});
