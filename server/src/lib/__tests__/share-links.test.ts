import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

process.env.BREWLAB_DB = ':memory:';
const { runMigrations } = await import('../migrate.ts');
const { forgetLinksGoneFrom, saveShareLink, shareTarget } = await import('../share-links.ts');

const sent = {
  origin: 'custom',
  sync_state: 'pushed',
  fellow_profile_id: 'fp_1',
  source_device_id: 'FS_1',
};

const refusal = (row: typeof sent | Record<string, unknown>) => {
  const target = shareTarget({ ...sent, ...row });
  return 'refusal' in target ? target.refusal : null;
};

test('a profile of ours that is on the machine as it is here is shared from that machine', () => {
  assert.deepEqual(shareTarget(sent), { deviceId: 'FS_1', fellowProfileId: 'fp_1' });
});

test('a profile that never went to the machine cannot be shared', () => {
  assert.match(
    refusal({ origin: 'local', sync_state: 'local', fellow_profile_id: null }) ?? '',
    /Send this profile to Fellow first/,
  );
  assert.ok(refusal({ source_device_id: null }));
});

test('factory and Drop profiles are not ours to share', () => {
  assert.ok(refusal({ origin: 'factory' }));
  assert.ok(refusal({ origin: 'drop' }));
});

test('a profile edited since it was sent asks to be sent again', () => {
  assert.match(refusal({ sync_state: 'stale' }) ?? '', /Send it to Fellow again/);
});

function bench() {
  const db = new DatabaseSync(':memory:');
  runMigrations(db);
  db.prepare('INSERT INTO users (id, email, display_name, created_at) VALUES (?, ?, ?, ?)').run(
    'usr_me',
    'me@example.com',
    'me',
    '2026-01-01',
  );
  const add = (id: string, fellowId: string, device: string) =>
    db
      .prepare(
        `INSERT INTO brew_profiles
           (id, user_id, name, profile, sync_state, fellow_profile_id, source_device_id,
            origin, share_link, created_at, updated_at)
         VALUES (?, 'usr_me', ?, '{}', 'pushed', ?, ?, 'custom', ?, '2026-01-01', '2026-01-01')`,
      )
      .run(id, id, fellowId, device, `https://brew.link/p/${id}/espresso`);
  const link = (id: string) =>
    (
      db.prepare('SELECT share_link FROM brew_profiles WHERE id = ?').get(id) as {
        share_link: string | null;
      }
    ).share_link;
  return { db, add, link };
}

test('a profile deleted in the Fellow app loses its link when the machine is next read', () => {
  const { db, add, link } = bench();
  add('prf_kept', 'fp_kept', 'FS_1');
  add('prf_gone', 'fp_gone', 'FS_1');

  forgetLinksGoneFrom(db, 'usr_me', 'FS_1', [{ id: 'fp_kept' }, { id: 'fp_other' }]);

  assert.equal(link('prf_kept'), 'https://brew.link/p/prf_kept/espresso');
  assert.equal(link('prf_gone'), null);
});

test("another machine's listing leaves this machine's links alone", () => {
  const { db, add, link } = bench();
  add('prf_one', 'fp_one', 'FS_1');

  forgetLinksGoneFrom(db, 'usr_me', 'FS_2', []);

  assert.equal(link('prf_one'), 'https://brew.link/p/prf_one/espresso');
});

test('a new link is saved for the copy it was made from', () => {
  const { db, add, link } = bench();
  add('prf_one', 'fp_one', 'FS_1');
  db.prepare('UPDATE brew_profiles SET share_link = NULL').run();

  const target = { deviceId: 'FS_1', fellowProfileId: 'fp_one' };
  assert.equal(saveShareLink(db, 'prf_one', target, 'https://brew.link/p/new/espresso'), true);
  assert.equal(link('prf_one'), 'https://brew.link/p/new/espresso');
});

test('a link made just before a push replaced the copy is not saved', () => {
  const { db, add, link } = bench();
  add('prf_one', 'fp_old', 'FS_1');
  // The push landed while Fellow was making the link for fp_old.
  db.prepare("UPDATE brew_profiles SET fellow_profile_id = 'fp_new', share_link = NULL").run();

  const target = { deviceId: 'FS_1', fellowProfileId: 'fp_old' };
  assert.equal(saveShareLink(db, 'prf_one', target, 'https://brew.link/p/old/espresso'), false);
  assert.equal(link('prf_one'), null);
});

test('a link is not saved once the profile has been edited', () => {
  const { db, add, link } = bench();
  add('prf_one', 'fp_one', 'FS_1');
  db.prepare("UPDATE brew_profiles SET sync_state = 'stale', share_link = NULL").run();

  const target = { deviceId: 'FS_1', fellowProfileId: 'fp_one' };
  assert.equal(saveShareLink(db, 'prf_one', target, 'https://brew.link/p/x/espresso'), false);
  assert.equal(link('prf_one'), null);
});
