import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { Coffee } from '@brewlab/shared';
import { runMigrations } from '../migrate.ts';
import { forViewer, setPinned } from '../pins.ts';

// Catch pinning someone else's coffee and a pin leaking onto another person's view.
function shelf() {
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
  const add = (id: string, owner: string, createdAt: string) =>
    db
      .prepare(
        'INSERT INTO coffees (id, owner_id, name, roaster, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(id, owner, id, 'Roaster', createdAt);
  add('cof_old', 'usr_me', '2026-01-01');
  add('cof_mid', 'usr_me', '2026-02-01');
  add('cof_new', 'usr_me', '2026-03-01');
  add('cof_theirs', 'usr_them', '2026-03-01');
  return db;
}

const pinnedAt = (db: DatabaseSync, id: string) =>
  (db.prepare('SELECT pinned_at FROM coffees WHERE id = ?').get(id) as { pinned_at: string | null })
    .pinned_at;

test('coffees start unpinned, including ones already on the shelf', () => {
  const db = shelf();
  assert.equal(pinnedAt(db, 'cof_old'), null);
});

test('an owner pins and unpins their own coffee', () => {
  const db = shelf();
  assert.equal(setPinned(db, 'cof_old', 'usr_me', true, '2026-04-01T10:00:00Z'), true);
  assert.equal(pinnedAt(db, 'cof_old'), '2026-04-01T10:00:00Z');
  assert.equal(setPinned(db, 'cof_old', 'usr_me', false, '2026-04-02T10:00:00Z'), true);
  assert.equal(pinnedAt(db, 'cof_old'), null);

  // Pinning again moves the time on, so it goes back to the top.
  setPinned(db, 'cof_old', 'usr_me', true, '2026-04-01T10:00:00Z');
  setPinned(db, 'cof_old', 'usr_me', true, '2026-04-03T10:00:00Z');
  assert.equal(pinnedAt(db, 'cof_old'), '2026-04-03T10:00:00Z');
});

test("nobody can pin someone else's coffee, or one that isn't there", () => {
  const db = shelf();
  assert.equal(setPinned(db, 'cof_theirs', 'usr_me', true, '2026-04-01'), false);
  assert.equal(pinnedAt(db, 'cof_theirs'), null);
  assert.equal(setPinned(db, 'cof_missing', 'usr_me', true, '2026-04-01'), false);
});

// A whole coffee, so forViewer is tested on what it actually receives.
const coffeeOf = (over: Partial<Coffee>): Coffee => ({
  id: 'cof_1',
  ownerId: 'usr_me',
  ownerName: 'Me',
  name: 'Kenya',
  roaster: 'Roaster',
  origin: null,
  region: null,
  producer: null,
  varietal: null,
  process: null,
  roastLevel: null,
  altitudeMasl: null,
  roastDate: null,
  tastingNotes: [],
  url: null,
  notes: null,
  isPublic: true,
  clonedFromId: null,
  createdAt: '2026-01-01',
  pinnedAt: null,
  finishedAt: null,
  bagOpenedAt: null,
  freezer: [],
  spareBags: [],
  photoUrl: null,
  ...over,
});

test('a pin is only ever shown to its owner', () => {
  const coffee = coffeeOf({ pinnedAt: '2026-04-01' });
  assert.equal(forViewer(coffee, 'usr_me').pinnedAt, '2026-04-01');
  assert.equal(forViewer(coffee, 'usr_them').pinnedAt, null);
  assert.equal(forViewer(coffee, undefined).pinnedAt, null);
});

test("a bag's roast date is only ever shown to its owner", () => {
  const coffee = coffeeOf({ roastDate: '2026-03-20' });
  assert.equal(forViewer(coffee, 'usr_me').roastDate, '2026-03-20');
  assert.equal(forViewer(coffee, 'usr_them').roastDate, null);
  assert.equal(forViewer(coffee, undefined).roastDate, null);
});
