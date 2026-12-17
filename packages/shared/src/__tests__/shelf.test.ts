import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openCoffees, splitShelf } from '../shelf.ts';
import type { Coffee, SpareBag } from '../types.ts';

const coffee = (
  id: string,
  createdAt: string,
  pinnedAt: string | null = null,
  finishedAt: string | null = null,
  freezer: Coffee['freezer'] = [],
  spareBags: SpareBag[] = [],
) => ({ id, createdAt, pinnedAt, finishedAt, freezer, spareBags }) as Coffee;
const inFreezer = (frozenOn: string, thawedOn: string | null = null) => [
  { id: `frz_${frozenOn}`, frozenOn, thawedOn },
];
const spare = (freezer: SpareBag['freezer'] = []): SpareBag => ({
  id: `spr_${freezer[0]?.frozenOn ?? 'sealed'}`,
  roastDate: '2026-01-01',
  addedAt: '2026-01-02',
  freezer,
});
const ids = (list: Coffee[]) => list.map((c) => c.id);

test('pinned coffees come first, the latest pin on top; the rest newest first', () => {
  const { pinned, rest } = splitShelf([
    coffee('old', '2026-01-01'),
    coffee('pinned-early', '2026-03-01', '2026-04-01'),
    coffee('new', '2026-03-05'),
    coffee('pinned-late', '2026-02-01', '2026-04-02'),
  ]);
  assert.deepEqual(ids(pinned), ['pinned-late', 'pinned-early']);
  assert.deepEqual(ids(rest), ['new', 'old']);
});

test('finished bags go last, the latest finished first, and leave the pins', () => {
  const { pinned, rest, finished } = splitShelf([
    coffee('open', '2026-01-01'),
    coffee('done-early', '2026-02-01', null, '2026-04-01'),
    coffee('done-pinned', '2026-01-15', '2026-03-01', '2026-04-03'),
    coffee('done-late', '2026-01-10', null, '2026-04-02'),
  ]);
  assert.deepEqual(ids(pinned), []);
  assert.deepEqual(ids(rest), ['open']);
  assert.deepEqual(ids(finished), ['done-pinned', 'done-late', 'done-early']);
});

test('frozen bags go in the freezer, the latest frozen first, and leave the pins', () => {
  const { pinned, rest, frozen, finished } = splitShelf([
    coffee('open', '2026-01-01'),
    coffee('frozen-early', '2026-02-01', null, null, inFreezer('2026-04-01')),
    coffee('frozen-pinned', '2026-01-15', '2026-03-01', null, inFreezer('2026-04-03')),
    coffee('thawed', '2026-01-10', null, null, inFreezer('2026-03-01', '2026-03-20')),
  ]);
  assert.deepEqual(ids(pinned), []);
  assert.deepEqual(ids(rest), ['thawed', 'open']);
  assert.deepEqual(ids(frozen), ['frozen-pinned', 'frozen-early']);
  assert.deepEqual(ids(finished), []);
  assert.equal(frozen[0]?.pinnedAt, '2026-03-01', 'its pin waits for it to come out');
});

test('while a bag is open, it decides where the coffee sits, whatever its spares', () => {
  const { rest, frozen } = splitShelf([
    coffee('open', '2026-01-01', null, null, [], [spare(inFreezer('2026-04-01'))]),
    coffee('frozen', '2026-01-02', null, null, inFreezer('2026-04-02'), [spare()]),
  ]);
  assert.deepEqual(ids(rest), ['open']);
  assert.deepEqual(ids(frozen), ['frozen']);
});

test('a finished coffee with a sealed spare is back on the shelf, pins and all', () => {
  const { pinned, rest, frozen, finished } = splitShelf([
    coffee(
      'waiting',
      '2026-01-01',
      null,
      '2026-04-01',
      [],
      [spare(), spare(inFreezer('2026-03-01'))],
    ),
    coffee('waiting-pinned', '2026-01-02', '2026-03-01', '2026-04-02', [], [spare()]),
  ]);
  assert.deepEqual(ids(pinned), ['waiting-pinned']);
  assert.deepEqual(ids(rest), ['waiting']);
  assert.deepEqual(ids(frozen), []);
  assert.deepEqual(ids(finished), []);
});

test('a finished coffee whose spares are all frozen waits in the freezer, by its latest', () => {
  const { frozen, finished } = splitShelf([
    coffee('bag-frozen', '2026-01-01', null, null, inFreezer('2026-04-03')),
    coffee(
      'spares-frozen',
      '2026-01-02',
      null,
      '2026-04-01',
      [],
      [spare(inFreezer('2026-03-01')), spare(inFreezer('2026-04-05'))],
    ),
    coffee('thawed-spare-gone', '2026-01-03', null, '2026-04-01'),
  ]);
  assert.deepEqual(ids(frozen), ['spares-frozen', 'bag-frozen']);
  assert.deepEqual(ids(finished), ['thawed-spare-gone']);
});

test('a spare waiting on the shelf is no bag to log a shot against', () => {
  const list = [coffee('waiting', '2026-01-01', null, '2026-04-01', [], [spare()])];
  assert.deepEqual(ids(openCoffees(list)), []);
});

test('an empty shelf, or one with nothing pinned or finished, splits cleanly', () => {
  assert.deepEqual(splitShelf([]), { pinned: [], rest: [], frozen: [], finished: [] });
  const { pinned, rest, finished } = splitShelf([coffee('a', '2026-01-01')]);
  assert.deepEqual(ids(pinned), []);
  assert.deepEqual(ids(rest), ['a']);
  assert.deepEqual(ids(finished), []);
});

test('leaves the list it was given alone', () => {
  const list = [coffee('a', '2026-01-01'), coffee('b', '2026-02-01')];
  splitShelf(list);
  assert.deepEqual(ids(list), ['a', 'b']);
});

test('a shot is logged against an open bag, or the finished one it was opened on', () => {
  const list = [
    coffee('done', '2026-03-01', null, '2026-04-01'),
    coffee('open-new', '2026-02-01'),
    coffee('open-old', '2026-01-01'),
  ];
  assert.deepEqual(ids(openCoffees(list)), ['open-new', 'open-old']);
  assert.deepEqual(ids(openCoffees(list, 'done')), ['done', 'open-new', 'open-old']);
  assert.deepEqual(ids(openCoffees(list, null)), ['open-new', 'open-old']);
});

test('a shot is not logged against a bag in the freezer, unless the form was opened on it', () => {
  const list = [
    coffee('frozen', '2026-03-01', null, null, inFreezer('2026-04-01')),
    coffee('thawed', '2026-02-01', null, null, inFreezer('2026-03-01', '2026-03-10')),
  ];
  assert.deepEqual(ids(openCoffees(list)), ['thawed']);
  assert.deepEqual(ids(openCoffees(list, 'frozen')), ['frozen', 'thawed']);
});
