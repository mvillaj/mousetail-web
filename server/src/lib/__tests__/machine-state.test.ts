import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

process.env.BREWLAB_DB = ':memory:';
const { runMigrations } = await import('../migrate.ts');
const { recordDeletedCopy, recordMachineListing } = await import('../machine-state.ts');

const wire = (id: string) => ({
  id,
  title: 'House shot',
  notes: 'Sweet and round',
  roasterName: null,
  grindSize: 2,
  dose: 18,
  ratio: 2,
  temperature: 93,
  adaptive: false,
  decliningTemp: 'off',
  transition: 'smooth',
  preInfusionEnabled: true,
  preInfusionHoldPressure: 3,
  preInfusionFillFlowRate: 4,
  preInfusionDuration: 6,
  infusion: [{ duration: 25, pressure: 9 }],
  rampDownEnabled: false,
  rampDownEndPressure: null,
  rampDownDuration: null,
  folder: 'custom',
  settingsVersion: 1000,
});

const NOON = '2026-12-25T12:00:00.000Z';
const ONE = '2026-12-25T13:00:00.000Z';

function bench() {
  const db = new DatabaseSync(':memory:');
  runMigrations(db);
  const addUser = db.prepare(
    'INSERT INTO users (id, email, display_name, created_at) VALUES (?, ?, ?, ?)',
  );
  for (const u of ['me', 'them']) addUser.run(`usr_${u}`, `${u}@example.com`, u, '2026-01-01');

  // Sent to FS_1 as `fp_<name>`, unless told otherwise.
  const add = (name: string, over: { user?: string; device?: string; synced?: unknown } = {}) => {
    const synced = 'synced' in over ? over.synced : wire(`fp_${name}`);
    db.prepare(
      `INSERT INTO brew_profiles
         (id, user_id, name, profile, sync_state, fellow_profile_id, source_device_id, origin,
          synced_wire, share_link, created_at, updated_at)
       VALUES (?, ?, ?, '{}', 'stale', ?, ?, 'custom', ?, 'https://brew.link/p/x', '2026-01-01',
               '2026-01-01')`,
    ).run(
      `prf_${name}`,
      over.user ?? 'usr_me',
      name,
      `fp_${name}`,
      over.device ?? 'FS_1',
      synced ? JSON.stringify(synced) : null,
    );
  };
  // Spread, as a row has no prototype and deepEqual minds.
  const read = (name: string): Record<string, unknown> => ({
    ...db.prepare('SELECT * FROM brew_profiles WHERE id = ?').get(`prf_${name}`),
  });
  const list = (onMachine: unknown[], startedAt = NOON) =>
    recordMachineListing(db, 'usr_me', 'FS_1', onMachine, startedAt);
  return { db, add, read, list };
}

test('one listing updates every profile sent to that machine', () => {
  const { add, read, list } = bench();
  for (const name of ['same', 'edited', 'gone', 'marked']) add(name);

  list([
    { ...wire('fp_same'), settingsVersion: 5 },
    { ...wire('fp_edited'), temperature: 95 },
    { ...wire('fp_marked'), deletedAt: '2026-12-24' },
    wire('fp_other'),
  ]);

  assert.equal(read('same').machine_state, 'in_sync');
  assert.equal(read('edited').machine_state, 'changed');
  assert.equal(read('gone').machine_state, 'gone');
  assert.equal(read('marked').machine_state, 'gone');
  assert.equal(read('same').machine_checked_at, NOON);
});

test('it never touches the profile, or whether it was edited here', () => {
  const { add, read, list } = bench();
  add('edited');
  const before = read('edited');

  list([{ ...wire('fp_edited'), title: 'Renamed in Fellow' }]);

  assert.deepEqual(read('edited'), {
    ...before,
    machine_state: 'changed',
    machine_checked_at: NOON,
  });
});

test('a link goes with the copy it loads, and only then', () => {
  const { add, read, list } = bench();
  add('kept');
  add('gone');
  list([wire('fp_kept')]);
  assert.equal(read('kept').share_link, 'https://brew.link/p/x');
  assert.equal(read('gone').share_link, null);
});

test('an empty or unreadable listing changes nothing', () => {
  const { add, read, list } = bench();
  add('one');
  const before = read('one');
  // The client hands on an answer that isn't a list as its only entry.
  for (const answer of [[], [null], [{ profiles: [wire('fp_one')] }], [wire('fp_two'), null]]) {
    list(answer);
    assert.deepEqual(read('one'), before);
  }
});

test("another machine's profiles, and another user's, are left alone", () => {
  const { add, read, list } = bench();
  add('elsewhere', { device: 'FS_2' });
  add('theirs', { user: 'usr_them' });
  list([wire('fp_other')]);
  assert.equal(read('elsewhere').machine_state, null);
  assert.equal(read('theirs').machine_state, null);
});

test('a listing overtaken by a newer check is ignored', () => {
  const { add, read, list } = bench();
  add('one');
  list([wire('fp_one')], ONE);
  list([wire('fp_other')], NOON);
  assert.equal(read('one').machine_state, 'in_sync');
  assert.equal(read('one').machine_checked_at, ONE);
});

test('a copy that cannot be compared says nothing, rather than what was true before', () => {
  const { db, add, read, list } = bench();
  add('no_baseline', { synced: null });
  add('unreadable');
  db.exec("UPDATE brew_profiles SET machine_state = 'in_sync'");
  list([wire('fp_no_baseline'), { id: 'fp_unreadable' }]);
  assert.equal(read('no_baseline').machine_state, null);
  assert.equal(read('unreadable').machine_state, null);
  assert.equal(read('unreadable').share_link, 'https://brew.link/p/x');
});

test('a copy deleted through us is gone for every profile that pointed at it', () => {
  const { db, add, read } = bench();
  add('one');
  add('twin');
  add('other');
  db.exec("UPDATE brew_profiles SET fellow_profile_id = 'fp_one' WHERE id = 'prf_twin'");
  recordDeletedCopy(db, 'usr_me', 'FS_1', 'fp_one', NOON);
  assert.equal(read('twin').machine_state, 'gone');
  assert.equal(read('twin').share_link, null);
  assert.equal(read('other').machine_state, null);
});
