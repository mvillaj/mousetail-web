import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { Coffee } from '@brewlab/shared';
import type { NewSpare } from '../bags.ts';
import type { FreezerAction } from '../freezer.ts';

// db.ts opens the app's database on import; keep that one in memory too.
process.env.BREWLAB_DB = ':memory:';
const { runMigrations } = await import('../migrate.ts');
const { changeBag, changeFreezer, changeSpares, coffeeFor, publicCoffees, shelfOf } =
  await import('../coffees.ts');

function bench() {
  const db = new DatabaseSync(':memory:');
  runMigrations(db);
  db.exec('PRAGMA foreign_keys = ON');
  for (const user of ['usr_me', 'usr_them']) {
    db.prepare('INSERT INTO users (id, email, display_name, created_at) VALUES (?, ?, ?, ?)').run(
      user,
      `${user}@example.com`,
      user,
      '2026-01-01',
    );
  }
  const coffee = db.prepare(
    `INSERT INTO coffees (id, owner_id, name, roaster, roast_date, is_public, created_at)
     VALUES (?, ?, 'Coffee', 'Roaster', '2026-03-01', 1, '2026-03-05T08:00:00Z')`,
  );
  coffee.run('cof_mine', 'usr_me');
  coffee.run('cof_other', 'usr_me');
  coffee.run('cof_theirs', 'usr_them');
  return db;
}

const NOW = '2026-03-20T09:00:00Z';

function add(db: DatabaseSync, spare: Partial<NewSpare>, coffeeId = 'cof_mine', owner = 'usr_me') {
  const action = { kind: 'add', spare: { roastDate: null, frozenOn: null, ...spare } } as const;
  return changeSpares(db, coffeeId, owner, action, NOW);
}

// The one spare `add` just made.
function lastSpare(result: ReturnType<typeof add>) {
  assert.ok(result.ok);
  const spare = result.coffee.spareBags.at(-1);
  assert.ok(spare);
  return spare;
}

const freezeSpare = (
  db: DatabaseSync,
  spareId: string,
  action: FreezerAction,
  owner = 'usr_me',
  coffeeId = 'cof_mine',
) => changeFreezer(db, coffeeId, owner, action, spareId);

const mine = (db: DatabaseSync) => coffeeFor(db, 'cof_mine', 'usr_me') as Coffee;
const days = (c: { freezer: Coffee['freezer'] }) => c.freezer.map((s) => [s.frozenOn, s.thawedOn]);

function refusal(result: { ok: true } | { ok: false; status: number; error: string }) {
  return result.ok ? null : [result.status, result.error];
}

test('a spare bag sits beside the open one, with its own roast date and freezer', () => {
  const db = bench();
  const spare = lastSpare(add(db, { roastDate: '2026-03-10', frozenOn: '2026-03-12' }));
  assert.equal(spare.roastDate, '2026-03-10');
  assert.equal(spare.addedAt, NOW);
  assert.deepEqual(days(spare), [['2026-03-12', null]], 'straight into the freezer');

  const coffee = mine(db);
  assert.equal(coffee.roastDate, '2026-03-01', 'the open bag keeps its roast date');
  assert.deepEqual(coffee.freezer, [], 'and is not frozen');
  assert.deepEqual(
    shelfOf(db, 'usr_me')
      .find((c) => c.id === 'cof_mine')
      ?.spareBags.map((s) => s.id),
    [spare.id],
    'the shelf lists it',
  );
  assert.deepEqual(
    shelfOf(db, 'usr_me').find((c) => c.id === 'cof_other')?.spareBags,
    [],
    'under its own coffee only',
  );
  assert.deepEqual(
    shelfOf(db, 'usr_me').find((c) => c.id === 'cof_mine')?.freezer,
    [],
    "the shelf doesn't mistake the spare's freezer time for the open bag's",
  );

  const done = changeBag(db, 'cof_mine', 'usr_me', { kind: 'finish' }, NOW);
  assert.ok(done.ok, 'a frozen spare does not hold the open bag back');
});

test('a spare goes in and out of the freezer while the open bag does too', () => {
  const db = bench();
  const spare = lastSpare(add(db, { roastDate: '2026-03-10' }));
  assert.ok(changeFreezer(db, 'cof_mine', 'usr_me', { kind: 'freeze', frozenOn: '2026-03-11' }).ok);
  assert.ok(freezeSpare(db, spare.id, { kind: 'freeze', frozenOn: '2026-03-12' }).ok);
  assert.deepEqual(refusal(freezeSpare(db, spare.id, { kind: 'freeze', frozenOn: '2026-03-13' })), [
    409,
    'This bag is already in the freezer',
  ]);
  assert.ok(freezeSpare(db, spare.id, { kind: 'takeOut', thawedOn: '2026-03-15' }).ok);

  const coffee = mine(db);
  assert.deepEqual(days(coffee), [['2026-03-11', null]], 'the open bag is still frozen');
  assert.deepEqual(days(coffee.spareBags[0]), [['2026-03-12', '2026-03-15']]);

  assert.deepEqual(
    refusal(freezeSpare(db, spare.id, { kind: 'freeze', frozenOn: '2026-03-09' })),
    [400, "Freeze date can't be before the roast date"],
    "bounded by the spare's roast date, not the open bag's",
  );
});

test("a spare's freezer dates are corrected on the spare, and nowhere else", () => {
  const db = bench();
  const spare = lastSpare(add(db, { roastDate: '2026-03-10', frozenOn: '2026-03-12' }));
  const stint = spare.freezer[0];
  assert.ok(stint);
  assert.deepEqual(
    refusal(changeFreezer(db, 'cof_mine', 'usr_me', { kind: 'remove', stintId: stint.id })),
    [404, 'Freezer dates not found'],
    "the open bag's routes don't reach a spare's dates",
  );
  const fixed = freezeSpare(db, spare.id, {
    kind: 'correct',
    stintId: stint.id,
    frozenOn: '2026-03-11',
    thawedOn: '2026-03-14',
  });
  assert.ok(fixed.ok);
  assert.deepEqual(days(mine(db).spareBags[0]), [['2026-03-11', '2026-03-14']]);
  assert.ok(freezeSpare(db, spare.id, { kind: 'remove', stintId: stint.id }).ok);
  assert.deepEqual(mine(db).spareBags[0]?.freezer, []);
});

test('opening a frozen spare takes it out, and files the old bag away', () => {
  const db = bench();
  assert.ok(changeFreezer(db, 'cof_mine', 'usr_me', { kind: 'freeze', frozenOn: '2026-03-03' }).ok);
  assert.ok(
    changeFreezer(db, 'cof_mine', 'usr_me', { kind: 'takeOut', thawedOn: '2026-03-06' }).ok,
  );
  const spare = lastSpare(add(db, { roastDate: '2026-03-10', frozenOn: '2026-03-12' }));
  const open = (thawedOn: string | null) =>
    changeBag(
      db,
      'cof_mine',
      'usr_me',
      { kind: 'start', next: { spareId: spare.id, thawedOn } },
      '2026-04-01T09:00:00Z',
    );

  assert.deepEqual(refusal(open(null)), [400, 'Say when the bag came out of the freezer']);
  assert.deepEqual(refusal(open('2026-03-11')), [
    400,
    "Take-out date can't be before the freeze date",
  ]);
  assert.equal(mine(db).spareBags.length, 1, 'a refusal changes nothing');

  assert.ok(open('2026-04-01').ok);
  const coffee = mine(db);
  assert.equal(coffee.roastDate, '2026-03-10', "the spare's roast date is the open bag's now");
  assert.equal(coffee.bagOpenedAt, '2026-04-01T09:00:00Z');
  assert.deepEqual(days(coffee), [['2026-03-12', '2026-04-01']], 'its freezer time came with it');
  assert.deepEqual(coffee.spareBags, [], 'and it is no longer a spare');
  const filed = coffee.pastBags?.[0];
  assert.equal(filed?.roastDate, '2026-03-01');
  assert.deepEqual(
    filed && days(filed),
    [['2026-03-03', '2026-03-06']],
    'the old bag keeps its own',
  );
});

test('opening a spare that was never frozen needs no take-out date', () => {
  const db = bench();
  const spare = lastSpare(add(db, { roastDate: '2026-03-10' }));
  const opened = changeBag(
    db,
    'cof_mine',
    'usr_me',
    { kind: 'start', next: { spareId: spare.id, thawedOn: null } },
    NOW,
  );
  assert.ok(opened.ok);
  assert.equal(opened.coffee.roastDate, '2026-03-10');
  assert.deepEqual(opened.coffee.freezer, []);
});

test('a spare is opened only by its own coffee, and only while the open bag is out', () => {
  const db = bench();
  const spare = lastSpare(add(db, { roastDate: '2026-03-10' }, 'cof_other'));
  const start = { kind: 'start', next: { spareId: spare.id, thawedOn: null } } as const;
  assert.deepEqual(refusal(changeBag(db, 'cof_mine', 'usr_me', start, NOW)), [
    404,
    'Bag not found',
  ]);

  assert.ok(
    changeFreezer(db, 'cof_other', 'usr_me', { kind: 'freeze', frozenOn: '2026-03-11' }).ok,
  );
  assert.deepEqual(refusal(changeBag(db, 'cof_other', 'usr_me', start, NOW)), [
    409,
    'Take the bag out of the freezer first',
  ]);
});

test('a spare added by mistake is removed with its freezer dates', () => {
  const db = bench();
  const spare = lastSpare(add(db, { roastDate: '2026-03-10', frozenOn: '2026-03-12' }));
  const removed = changeSpares(
    db,
    'cof_mine',
    'usr_me',
    { kind: 'remove', spareId: spare.id },
    NOW,
  );
  assert.ok(removed.ok);
  assert.deepEqual(removed.coffee.spareBags, []);
  assert.equal(
    db.prepare('SELECT COUNT(*) AS n FROM coffee_freezer_stints').get()?.n,
    0,
    'no freezer dates left behind',
  );
  assert.deepEqual(
    refusal(changeSpares(db, 'cof_mine', 'usr_me', { kind: 'remove', spareId: spare.id }, NOW)),
    [404, 'Bag not found'],
  );
});

test("nobody can touch someone else's spares, or see them", () => {
  const db = bench();
  const spare = lastSpare(add(db, { roastDate: '2026-03-10', frozenOn: '2026-03-12' }));

  assert.deepEqual(refusal(add(db, {}, 'cof_mine', 'usr_them')), [404, 'Coffee not found']);
  assert.deepEqual(
    refusal(changeSpares(db, 'cof_mine', 'usr_them', { kind: 'remove', spareId: spare.id }, NOW)),
    [404, 'Bag not found'],
  );
  assert.deepEqual(
    refusal(freezeSpare(db, spare.id, { kind: 'takeOut', thawedOn: '2026-03-15' }, 'usr_them')),
    [404, 'Bag not found'],
  );
  assert.deepEqual(
    refusal(
      changeBag(
        db,
        'cof_mine',
        'usr_them',
        { kind: 'start', next: { spareId: spare.id, thawedOn: '2026-03-15' } },
        NOW,
      ),
    ),
    [404, 'Coffee not found'],
  );
  assert.equal(mine(db).spareBags.length, 1, 'all refused, nothing changed');

  assert.deepEqual(
    coffeeFor(db, 'cof_mine', 'usr_them')?.spareBags,
    [],
    'a public read hides them',
  );
  assert.deepEqual(coffeeFor(db, 'cof_mine', undefined)?.spareBags, []);
  const explore = (viewer: string) =>
    publicCoffees(db, viewer, {}).find((c) => c.id === 'cof_mine')?.spareBags.length;
  assert.equal(explore('usr_them'), 0);
  assert.equal(explore('usr_me'), 1, 'the owner sees them in the shared library too');
});
