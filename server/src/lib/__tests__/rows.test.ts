import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STOCK_PROFILES } from '@brewlab/shared';
import { toProfile } from '../rows.ts';

const lever = { ...STOCK_PROFILES.find((p) => p.name === 'Lever')!, id: 'prf_1' };

const row = (profile: object, sourceWire: object | null) => ({
  id: 'prf_1',
  user_id: 'usr_1',
  name: 'Lever',
  is_public: 0,
  profile: JSON.stringify(profile),
  source_wire: sourceWire ? JSON.stringify(sourceWire) : null,
  sync_state: 'pushed',
  created_at: '2026-11-01T00:00:00.000Z',
  updated_at: '2026-11-01T00:00:00.000Z',
});

test('a profile imported before transitions were editable shows the one a push sends', () => {
  // Stored with no transition; the machine's original says fast, and a push replays it.
  const record = toProfile(row(lever, { transition: 'fast' }));
  assert.equal(record.profile.transition, 'fast');
});

test('a transition saved on the profile wins over the imported original', () => {
  const record = toProfile(row({ ...lever, transition: 'smooth' }, { transition: 'fast' }));
  assert.equal(record.profile.transition, 'smooth');
});

test('a profile with no original and no transition is left to the default', () => {
  assert.equal(toProfile(row(lever, null)).profile.transition, undefined);
  // A value we don't know is not shown as one we do.
  assert.equal(toProfile(row(lever, { transition: 'gentle' })).profile.transition, undefined);
});

test('declining temperature is read in from the original the same way', () => {
  assert.equal(toProfile(row(lever, { decliningTemp: 'on' })).profile.decliningTemp, true);
  assert.equal(
    toProfile(row({ ...lever, decliningTemp: false }, { decliningTemp: 'on' })).profile
      .decliningTemp,
    false,
    'saved on the profile wins',
  );
  assert.equal(toProfile(row(lever, null)).profile.decliningTemp, undefined);
});

test('the saved description is the one a push sends, not the copy left in the profile', () => {
  const stale = { ...lever, description: 'From the import' };
  const record = toProfile({ ...row(stale, null), description: 'Edited here' });
  assert.equal(record.profile.description, 'Edited here');
});

test('a cleared description is cleared on the profile too', () => {
  const stale = { ...lever, description: 'From the import' };
  const record = toProfile({ ...row(stale, null), description: null });
  assert.equal(record.profile.description, undefined);
});

test("a profile's share link is shown only while the machine has it as it is here", () => {
  const shared = { ...row(lever, null), share_link: 'https://brew.link/p/abc/espresso' };
  assert.equal(toProfile(shared).shareLink, 'https://brew.link/p/abc/espresso');
  assert.equal(toProfile({ ...shared, sync_state: 'stale' }).shareLink, null);
  assert.equal(toProfile(row(lever, null)).shareLink, null);
});

test("a profile imported before roasters were stored shows the machine's roaster", () => {
  assert.equal(toProfile(row(lever, { roasterName: 'Onyx' })).profile.roasterName, 'Onyx');
  assert.equal(toProfile(row(lever, { roasterName: null })).profile.roasterName, undefined);
});

test('a roaster saved on the profile wins over the original, and a cleared one stays cleared', () => {
  const edited = toProfile(
    row({ ...lever, roasterName: 'Tim Wendelboe' }, { roasterName: 'Onyx' }),
  );
  assert.equal(edited.profile.roasterName, 'Tim Wendelboe');
  const cleared = toProfile(row({ ...lever, roasterName: '' }, { roasterName: 'Onyx' }));
  assert.equal(cleared.profile.roasterName, '');
});
