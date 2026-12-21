import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

process.env.BREWLAB_DB = ':memory:';
const { runMigrations } = await import('../migrate.ts');
const { adoptMachineCopy, machineDrift, onMachineById, wireChanges } =
  await import('../fellow-drift.ts');

const wire = {
  id: 'fp_1',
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
};

test('a rewritten timestamp is not a change', () => {
  const rewritten = { ...wire, settingsVersion: 2000, updatedAt: '2026-02-01T00:00:00Z' };
  assert.deepEqual(wireChanges(wire, rewritten), []);
});

test('a missing roaster reads the same as a null one', () => {
  const { roasterName: _omitted, ...without } = wire;
  assert.deepEqual(wireChanges(wire, without), []);
});

test('a change smaller than the machine can show is not a change', () => {
  assert.deepEqual(wireChanges(wire, { ...wire, temperature: 93.05 }), []);
});

test('a changed pressure, temperature or name is reported as it reads on screen', () => {
  assert.deepEqual(wireChanges(wire, { ...wire, infusion: [{ duration: 25, pressure: 8 }] }), [
    { label: 'Infusion', was: '25 s at 9 bar', now: '25 s at 8 bar' },
  ]);
  assert.deepEqual(wireChanges(wire, { ...wire, temperature: 95, title: 'Renamed' }), [
    { label: 'Name', was: 'House shot', now: 'Renamed' },
    { label: 'Temperature', was: '199 °F', now: '203 °F' },
  ]);
});

test('the machine copy is found by id and a deleted one is not', () => {
  assert.equal(onMachineById([wire, { ...wire, id: 'fp_2' }], 'fp_2')?.id, 'fp_2');
  assert.equal(onMachineById([{ ...wire, deletedAt: '2026-02-01' }], 'fp_1'), null);
  assert.equal(onMachineById([wire], 'fp_missing'), null);
  assert.equal(onMachineById([wire], null), null);
});

test('an edit made on the machine since the last sync is reported', () => {
  const drift = machineDrift(JSON.stringify(wire), 'fp_1', [{ ...wire, temperature: 95 }]);
  assert.deepEqual(drift, [{ label: 'Temperature', was: '199 °F', now: '203 °F' }]);
});

test('a machine copy that still matches what was sent is no drift', () => {
  assert.equal(machineDrift(JSON.stringify(wire), 'fp_1', [{ ...wire, settingsVersion: 5 }]), null);
});

test('without a baseline there is nothing to compare, so no drift is reported', () => {
  assert.equal(machineDrift(null, 'fp_1', [{ ...wire, temperature: 95 }]), null);
  assert.equal(machineDrift('not json', 'fp_1', [{ ...wire, temperature: 95 }]), null);
});

test('a profile deleted on the machine is no drift', () => {
  assert.equal(machineDrift(JSON.stringify(wire), 'fp_1', []), null);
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
  const add = (id: string, name: string, state = 'stale') =>
    db
      .prepare(
        `INSERT INTO brew_profiles
           (id, user_id, name, profile, sync_state, fellow_profile_id, source_device_id, origin,
            created_at, updated_at)
         VALUES (?, 'usr_me', ?, '{}', ?, 'fp_1', 'FS_1', 'custom', '2026-01-01', '2026-01-01')`,
      )
      .run(id, name, state);
  const read = (id: string) =>
    db.prepare('SELECT * FROM brew_profiles WHERE id = ?').get(id) as Record<string, string>;
  return { db, add, read };
}

test("using Fellow's copy replaces the profile and keeps its id", () => {
  const { db, add, read } = bench();
  add('prf_a', 'Old name');

  adoptMachineCopy(db, { id: 'prf_a', user_id: 'usr_me' }, { ...wire, temperature: 95 });

  const row = read('prf_a');
  assert.equal(row.name, 'House shot');
  assert.equal(row.sync_state, 'pushed');
  const profile = JSON.parse(row.profile);
  assert.equal(profile.id, 'prf_a');
  assert.equal(profile.brewTempC, 95);
  assert.equal(JSON.parse(row.synced_wire).temperature, 95);
  assert.equal(JSON.parse(row.source_wire).temperature, 95);
});

test("Fellow's copy takes a copy name when another profile has its name, and stays unsent", () => {
  const { db, add, read } = bench();
  add('prf_a', 'Old name');
  add('prf_b', 'House shot', 'pushed');

  adoptMachineCopy(db, { id: 'prf_a', user_id: 'usr_me' }, wire);

  assert.equal(read('prf_a').name, 'House shot copy');
  assert.equal(read('prf_a').sync_state, 'stale');
});

test('an edited description is reported as a change', () => {
  assert.deepEqual(wireChanges(wire, { ...wire, notes: 'Sweet, round and a little nutty' }), [
    {
      label: 'Description',
      was: 'Sweet and round',
      now: 'Sweet, round and a little nutty',
    },
  ]);
});
