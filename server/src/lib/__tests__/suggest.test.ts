import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EDIT_LIMITS,
  PROFILE_ROASTER_MAX,
  baselineFor,
  targetsOf,
  type Coffee,
} from '@brewlab/shared';
import { describeBaseline, readAnswer } from '../suggest.ts';
import { ES1_GUIDE } from '../es1Guide.ts';

// The model judges which phases run before the yield from these times, so they must be right.
test('the baseline tells the model when each phase starts and ends', () => {
  const text = describeBaseline(
    baselineFor({ roastLevel: 'light', process: null, altitudeMasl: null }),
  );
  assert.match(text, /32 s of phases/);
  assert.match(text, /- Pre-infusion: 0-10 s, 10 s at 3 bar, filling at 4\.5 ml\/s/);
  assert.match(text, /- Infusion: 10-26 s, 16 s at 9 bar/);
  assert.match(text, /- Ramp down: 26-32 s, 6 s at 9 to 6 bar/);
  assert.match(text, /Transitions smooth\. Declining temperature off\./);
});

test('the guide quotes the limits code enforces', () => {
  assert.match(ES1_GUIDE, new RegExp(`temperature ±${EDIT_LIMITS.tempF} °F`));
  assert.match(ES1_GUIDE, new RegExp(`starts after ${EDIT_LIMITS.lateStartS} s`));
  assert.match(ES1_GUIDE, new RegExp(`within ${EDIT_LIMITS.totalS} s of the baseline`));
});

const COFFEE: Coffee = {
  id: 'cof_1',
  ownerId: 'usr_1',
  ownerName: 'Test',
  name: 'Guji',
  roaster: 'Test roaster',
  origin: 'Ethiopia',
  region: null,
  producer: null,
  varietal: null,
  process: 'washed',
  roastLevel: 'light',
  altitudeMasl: null,
  roastDate: null,
  tastingNotes: ['jasmine'],
  url: null,
  notes: null,
  isPublic: false,
  clonedFromId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  pinnedAt: null,
  photoUrl: null,
  finishedAt: null,
  bagOpenedAt: null,
  freezer: [],
  spareBags: [],
};
const base = baselineFor(COFFEE);
const answer = (shot: object) => ({
  flavorGoal: 'clarity',
  description: 'A clean cup.',
  shot: { ...targetsOf(base), ...shot },
  rationale: 'Because.',
});
const stageId = (i: number) => `s${i}`;

test('an answer is clamped into a profile, with its changes listed', () => {
  const read = readAnswer(COFFEE, undefined, answer({ brewTempF: 199 }), stageId);
  assert.ok(read.ok);
  assert.deepEqual(read.suggestion.changes, ['Temperature 201 → 199 °F']);
  const celsius = readAnswer(COFFEE, undefined, answer({ brewTempF: 199 }), stageId, 'C');
  assert.ok(celsius.ok);
  assert.deepEqual(celsius.suggestion.changes, ['Temperature 94 → 93 °C']);
  assert.equal(read.suggestion.flavorGoal, 'clarity');
  assert.equal(read.shot.brewTempF, 199, 'the raw answer is kept for the eval log');
});

test("the profile carries the coffee's roaster, cut to what a profile takes", () => {
  const read = readAnswer(COFFEE, undefined, answer({}), stageId);
  assert.ok(read.ok);
  assert.equal(read.suggestion.profile.roasterName, 'Test roaster');

  const long = readAnswer({ ...COFFEE, roaster: 'r'.repeat(120) }, undefined, answer({}), stageId);
  assert.ok(long.ok, 'a long roaster does not sink the suggestion');
  assert.equal(long.suggestion.profile.roasterName, 'r'.repeat(PROFILE_ROASTER_MAX));
});

test('the goal the person asked for wins over the one the model names', () => {
  const read = readAnswer(COFFEE, 'body', answer({}), stageId);
  assert.ok(read.ok);
  assert.equal(read.suggestion.flavorGoal, 'body');
});

test('an answer far outside the limits is turned away, saying why for the logs', () => {
  // A change sent where a value belongs: "lower by 2" as 2 °F.
  const read = readAnswer(COFFEE, undefined, answer({ brewTempF: 2 }), stageId);
  assert.ok(!read.ok);
  assert.equal(read.error, 'Could not design a profile for that coffee.');
  assert.equal(read.detail, "brewTempF 2 is far from the baseline's 201");
});

test('an answer that is not the expected shape is turned away', () => {
  const read = readAnswer(COFFEE, undefined, { flavorGoal: 'clarity' }, stageId);
  assert.ok(!read.ok);
  assert.equal(read.error, 'Could not design a profile for that coffee.');
  assert.equal(read.detail, undefined);
});
