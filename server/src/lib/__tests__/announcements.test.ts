import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { savePresentedAnnouncement, saveSeenAnnouncement } from '../announcements.ts';
import { runMigrations } from '../migrate.ts';

const OLDER = '2026-11-02-bean-freezer';
const NEWER = '2026-12-27-bag-photo';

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
  return db;
}

const seenBy = (db: DatabaseSync, id: string) =>
  (
    db.prepare('SELECT last_seen_announcement AS seen FROM users WHERE id = ?').get(id) as {
      seen: string | null;
    }
  ).seen;

test('opening an announcement is remembered on that account only', () => {
  const db = bench();
  assert.equal(seenBy(db, 'usr_me'), null);
  assert.equal(saveSeenAnnouncement(db, 'usr_me', { id: OLDER }), true);
  assert.equal(seenBy(db, 'usr_me'), OLDER);
  assert.equal(seenBy(db, 'usr_them'), null);
});

test('a newer announcement replaces an older one, never the other way round', () => {
  const db = bench();
  saveSeenAnnouncement(db, 'usr_me', { id: OLDER });
  saveSeenAnnouncement(db, 'usr_me', { id: NEWER });
  assert.equal(seenBy(db, 'usr_me'), NEWER);
  assert.equal(saveSeenAnnouncement(db, 'usr_me', { id: OLDER }), true);
  assert.equal(seenBy(db, 'usr_me'), NEWER);
});

test('anything but an announcement id is refused and nothing is written', () => {
  const db = bench();
  for (const body of [
    undefined,
    {},
    { id: 7 },
    { id: 'bag-photo' },
    { id: `${NEWER}${'x'.repeat(80)}` },
  ]) {
    assert.equal(saveSeenAnnouncement(db, 'usr_me', body), false);
  }
  assert.equal(seenBy(db, 'usr_me'), null);
});

test('being told about an announcement is kept apart from having opened it', () => {
  const db = bench();
  const presentedTo = (id: string) =>
    (
      db.prepare('SELECT last_presented_announcement AS told FROM users WHERE id = ?').get(id) as {
        told: string | null;
      }
    ).told;
  assert.equal(savePresentedAnnouncement(db, 'usr_me', { id: NEWER }), true);
  assert.equal(presentedTo('usr_me'), NEWER);
  assert.equal(seenBy(db, 'usr_me'), null);
  assert.equal(presentedTo('usr_them'), null);

  savePresentedAnnouncement(db, 'usr_me', { id: OLDER });
  assert.equal(presentedTo('usr_me'), NEWER);
  assert.equal(savePresentedAnnouncement(db, 'usr_me', { id: 'bag-photo' }), false);
});
