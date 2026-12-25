import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

process.env.BREWLAB_DB = ':memory:';
const { runMigrations } = await import('../migrate.ts');
const {
  adoptMachineCopy,
  checkAgainstMachine,
  copyToReplace,
  defaultPushDevice,
  isListed,
  machineDrift,
  matchesSyncedCopy,
  onMachineById,
  ownerOnMachine,
  wireChanges,
} = await import('../fellow-drift.ts');
const { fromEs1Wire } = await import('../../fellow/live.ts');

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

test('a profile that cannot be read in full is still listed, by id', () => {
  // Fellow is reported to send null pre-infusion fields on some profiles.
  const listing = [null, { id: '1_lightroast', preInfusionDuration: null }];
  assert.equal(isListed(listing, '1_lightroast'), true);
  assert.equal(isListed(listing, 'fp_1'), false);
});

test("only the user's own profiles on the machine are theirs to delete", () => {
  const owner = (over: Record<string, unknown>) => ownerOnMachine([{ ...wire, ...over }], 'fp_1');
  assert.equal(owner({}), 'user');
  assert.equal(owner({ folder: 'Fellow' }), 'fellow');
  assert.equal(owner({ folder: 'Drops' }), 'fellow');
  assert.equal(owner({ isDefaultProfile: true }), 'fellow');
  // An unknown or missing folder is never assumed to be the user's.
  assert.equal(owner({ folder: 'somethingNew' }), 'fellow');
  assert.equal(owner({ folder: undefined }), 'fellow');
});

test('a copy already deleted in the Fellow app has nothing left to delete', () => {
  assert.equal(ownerOnMachine([], 'fp_1'), 'gone');
  assert.equal(ownerOnMachine([{ ...wire, deletedAt: '2026-01-01' }], 'fp_1'), 'gone');
});

test('a listing that cannot be read never counts as already deleted', () => {
  // The client hands on an answer that isn't a list as its only entry.
  assert.equal(ownerOnMachine([null], 'fp_1'), 'unknown');
  assert.equal(ownerOnMachine([{ profiles: [wire] }], 'fp_1'), 'unknown');
  assert.equal(ownerOnMachine([null, wire], 'fp_1'), 'user');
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
  db.exec("UPDATE brew_profiles SET machine_state = 'changed'");

  adoptMachineCopy(db, { id: 'prf_a', user_id: 'usr_me' }, { ...wire, temperature: 95 });

  const row = read('prf_a');
  assert.equal(row.machine_state, 'in_sync');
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

// An update's answer as Fellow sent it, for a profile that was then listed unchanged.
const UPDATE_ANSWER = {
  id: 'fp_update',
  title: 'Update answer',
  grindSize: 2,
  dose: 19,
  ratio: 2.5,
  temperature: 93.88888888888889,
  transition: 'smooth',
  adaptive: false,
  decliningTemp: 'off',
  preInfusionEnabled: true,
  preInfusionHoldPressure: 3,
  preInfusionFillFlowRate: 4.5,
  preInfusionDuration: 12,
  infusion: [{ pressure: 8.5, duration: 14 }],
  rampDownEnabled: true,
  rampDownEndPressure: 6,
  rampDownDuration: 6,
  folder: 'custom',
  deviceId: 'FS_1',
  synced: true,
  updatedAt: '2026-12-21T05:49:43.945Z',
  deletedAt: null,
  settingsVersion: 1797832505,
  version: 16,
  notes: 'Peach and jasmine up front.',
};

test("an update's answer reads as the profile, so it can be the baseline", () => {
  assert.equal(onMachineById([UPDATE_ANSWER], 'fp_update')?.title, UPDATE_ANSWER.title);
  assert.equal(onMachineById([{ id: 'fp_update' }], 'fp_update'), null);
  assert.equal(onMachineById([UPDATE_ANSWER], 'another'), null);
});

test("an update's answer matches the same profile as the machine lists it", () => {
  const listed = { ...UPDATE_ANSWER, roasterName: null, settingsVersion: 1797832999 };
  assert.equal(machineDrift(JSON.stringify(UPDATE_ANSWER), 'fp_update', [listed]), null);
});

// A create's answer as Fellow sent it.
const CREATE_ANSWER = {
  ...UPDATE_ANSWER,
  id: 'fp_create',
  title: 'Create answer',
  createdAt: '2026-12-21T05:57:09.847Z',
  roasterName: null,
};

test("a create's answer reads as the profile and matches the machine's listing of it", () => {
  assert.equal(onMachineById([CREATE_ANSWER], 'fp_create')?.title, CREATE_ANSWER.title);
  const listed = { ...CREATE_ANSWER, settingsVersion: CREATE_ANSWER.settingsVersion + 1 };
  assert.equal(machineDrift(JSON.stringify(CREATE_ANSWER), 'fp_create', [listed]), null);
});

test('a space at the end of the notes is not a change', () => {
  const listed = { ...UPDATE_ANSWER, notes: `${UPDATE_ANSWER.notes} ` };
  assert.deepEqual(wireChanges(UPDATE_ANSWER, listed), []);
});

test('a profile still as it was last synced is in sync', () => {
  assert.deepEqual(checkAgainstMachine(JSON.stringify(wire), 'fp_1', [wire]), {
    status: 'in_sync',
  });
});

test('a profile edited on the machine is reported with what changed', () => {
  assert.deepEqual(checkAgainstMachine(JSON.stringify(wire), 'fp_1', [{ ...wire, dose: 19 }]), {
    status: 'changed',
    changes: [{ label: 'Dose', was: '18 g', now: '19 g' }],
  });
});

test('a profile with nothing saved from its last sync is unknown, not in sync', () => {
  assert.deepEqual(checkAgainstMachine(null, 'fp_1', [wire]), { status: 'unknown' });
});

test('a profile no longer on the machine is gone, with or without a saved copy', () => {
  assert.deepEqual(checkAgainstMachine(JSON.stringify(wire), 'fp_1', []), { status: 'gone' });
  assert.deepEqual(checkAgainstMachine(null, 'fp_1', []), { status: 'gone' });
});

test('a profile saved as it was last synced matches the machine copy, so there is nothing to send', () => {
  assert.equal(matchesSyncedCopy(fromEs1Wire(wire), wire, JSON.stringify(wire)), true);
});

test('a changed title is not a match, and putting it back is', () => {
  const profile = fromEs1Wire(wire);
  const baseline = JSON.stringify(wire);
  assert.equal(matchesSyncedCopy({ ...profile, name: 'Other name' }, wire, baseline), false);
  assert.equal(matchesSyncedCopy({ ...profile, name: wire.title }, wire, baseline), true);
});

test('a changed dose or stage is not a match', () => {
  const profile = fromEs1Wire(wire);
  const baseline = JSON.stringify(wire);
  assert.equal(matchesSyncedCopy({ ...profile, doseG: 19 }, wire, baseline), false);
  const stages = profile.stages.map((s) =>
    s.kind === 'infusion' ? { ...s, pressureBar: s.pressureBar - 1 } : s,
  );
  assert.equal(matchesSyncedCopy({ ...profile, stages }, wire, baseline), false);
});

test('with no saved copy to compare, an edited profile stays unsent', () => {
  assert.equal(matchesSyncedCopy(fromEs1Wire(wire), wire, null), false);
});

test('a half degree C is a change, even where both read as the same whole °F', () => {
  const half = { ...wire, temperature: 92.5 };
  assert.deepEqual(wireChanges(wire, half, 'C'), [
    { label: 'Temperature', was: '93 °C', now: '92.5 °C' },
  ]);
  assert.deepEqual(wireChanges(wire, half, 'F'), [
    { label: 'Temperature', was: '199.4 °F', now: '198.5 °F' },
  ]);
  const edited = { ...fromEs1Wire(wire), brewTempC: 92.5 };
  assert.equal(matchesSyncedCopy(edited, wire, JSON.stringify(wire)), false);
});

test('a temperature rounded on its way back from Fellow is not a change, in either unit', () => {
  const sent = { ...wire, temperature: 93.88888888888889 };
  for (const unit of ['F', 'C'] as const) {
    assert.deepEqual(wireChanges(sent, { ...wire, temperature: 93.88 }, unit), []);
  }
});

test('drift is reported in the unit asked for', () => {
  const drift = machineDrift(JSON.stringify(wire), 'fp_1', [{ ...wire, temperature: 90 }], 'C');
  assert.deepEqual(drift, [{ label: 'Temperature', was: '93 °C', now: '90 °C' }]);
});

test('a copy that is listed but unreadable is unknown, not gone', () => {
  assert.deepEqual(checkAgainstMachine(JSON.stringify(wire), 'fp_1', [{ id: 'fp_1' }]), {
    status: 'unknown',
  });
});

test('a push goes back to the machine that has our copy, else the first espresso machine', () => {
  const aiden = { id: 'aiden', supportsEspressoProfiles: false };
  const first = { id: 'es1_a', supportsEspressoProfiles: true };
  const second = { id: 'es1_b', supportsEspressoProfiles: true };
  const devices = [aiden, first, second];
  const on = (source_device_id: string | null, origin = 'custom') => ({ origin, source_device_id });
  assert.equal(defaultPushDevice(on('es1_b'), devices), second);
  assert.equal(defaultPushDevice(on('es1_gone'), devices), first);
  assert.equal(defaultPushDevice(on(null, 'local'), devices), first);
  assert.equal(defaultPushDevice(on('es1_a'), [aiden]), undefined);
});

test('a push replaces our own copy while it is on the machine', () => {
  const row = { origin: 'custom', fellow_profile_id: 'fp_1' };
  assert.equal(copyToReplace(row, [wire]), 'fp_1');
  // Unreadable is not gone: a second copy would be worse.
  assert.equal(copyToReplace(row, [{ id: 'fp_1' }]), 'fp_1');
});

test('a push makes a new profile once our copy was deleted in the Fellow app', () => {
  const row = { origin: 'custom', fellow_profile_id: 'fp_1' };
  assert.equal(copyToReplace(row, []), null);
  assert.equal(copyToReplace(row, [{ ...wire, deletedAt: '2026-02-01' }]), null);
});

test("a push never replaces one of Fellow's own profiles", () => {
  assert.equal(copyToReplace({ origin: 'factory', fellow_profile_id: 'fp_1' }, [wire]), null);
  assert.equal(copyToReplace({ origin: 'drop', fellow_profile_id: 'fp_1' }, [wire]), null);
});
