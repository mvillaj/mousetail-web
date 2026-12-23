import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { FreezerAction } from '../freezer.ts';

// db.ts opens the app's database on import; keep that one in memory too.
process.env.BREWLAB_DB = ':memory:';
const { runMigrations } = await import('../migrate.ts');
const { changeBag, changeFreezer, coffeeFor, publicCoffees, shelfOf } =
  await import('../coffees.ts');
const { roastedAfterFreezing } = await import('../freezer.ts');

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
  db.prepare(
    `INSERT INTO coffees (id, owner_id, name, roaster, roast_date, is_public, created_at)
     VALUES ('cof_mine', 'usr_me', 'Mine', 'Roaster', '2026-03-01', 1, '2026-03-05T08:00:00Z')`,
  ).run();
  return db;
}

const freezer = (db: DatabaseSync, action: FreezerAction, owner = 'usr_me') =>
  changeFreezer(db, 'cof_mine', owner, action);

// The stints without their ids, for comparing dates.
function dates(db: DatabaseSync) {
  return (coffeeFor(db, 'cof_mine', 'usr_me')?.freezer ?? []).map((s) => [s.frozenOn, s.thawedOn]);
}

function refusal(result: ReturnType<typeof freezer>) {
  return result.ok ? null : [result.status, result.error];
}

test('a bag goes into the freezer and comes out, and both dates are kept', () => {
  const db = bench();
  const frozen = freezer(db, { kind: 'freeze', frozenOn: '2026-03-10' });
  assert.ok(frozen.ok);
  assert.deepEqual(dates(db), [['2026-03-10', null]]);
  assert.deepEqual(
    shelfOf(db, 'usr_me')[0]?.freezer.map((s) => s.thawedOn),
    [null],
    'the shelf knows it is frozen',
  );

  assert.ok(freezer(db, { kind: 'takeOut', thawedOn: '2026-04-02' }).ok);
  assert.ok(freezer(db, { kind: 'freeze', frozenOn: '2026-04-02' }).ok, 'back in the same day');
  assert.deepEqual(dates(db), [
    ['2026-03-10', '2026-04-02'],
    ['2026-04-02', null],
  ]);
});

test('a freeze date may come before the bag was opened here, but not before its roast', () => {
  const db = bench();
  assert.ok(freezer(db, { kind: 'freeze', frozenOn: '2026-03-02' }).ok);
  const db2 = bench();
  assert.deepEqual(refusal(freezer(db2, { kind: 'freeze', frozenOn: '2026-02-28' })), [
    400,
    "Freeze date can't be before the roast date",
  ]);
});

test('a roast date may not move past a day the bag was frozen', () => {
  const db = bench();
  const after = (roastDate: string | null) => roastedAfterFreezing(db, 'cof_mine', roastDate);
  assert.equal(after('2026-03-20'), false, 'never frozen');
  assert.ok(freezer(db, { kind: 'freeze', frozenOn: '2026-03-10' }).ok);
  assert.equal(after('2026-03-11'), true);
  assert.equal(after('2026-03-10'), false, 'frozen the day it was roasted');
  assert.equal(after(null), false);
  assert.equal(after('last Tuesday'), false, 'free text bounds nothing');
});

test('the freezer refuses what cannot happen to one bag', () => {
  const db = bench();
  assert.deepEqual(refusal(freezer(db, { kind: 'takeOut', thawedOn: '2026-03-10' })), [
    409,
    "This bag isn't in the freezer",
  ]);
  freezer(db, { kind: 'freeze', frozenOn: '2026-03-10' });
  assert.deepEqual(refusal(freezer(db, { kind: 'freeze', frozenOn: '2026-03-12' })), [
    409,
    'This bag is already in the freezer',
  ]);
  assert.deepEqual(refusal(freezer(db, { kind: 'takeOut', thawedOn: '2026-03-09' })), [
    400,
    "Take-out date can't be before the freeze date",
  ]);
  freezer(db, { kind: 'takeOut', thawedOn: '2026-03-20' });
  assert.deepEqual(refusal(freezer(db, { kind: 'freeze', frozenOn: '2026-03-15' })), [
    409,
    'Those dates overlap another time in the freezer',
  ]);
  assert.deepEqual(dates(db), [['2026-03-10', '2026-03-20']], 'nothing changed');
});

test('a frozen bag must come out before it is finished or replaced', () => {
  const db = bench();
  freezer(db, { kind: 'freeze', frozenOn: '2026-03-10' });
  const now = '2026-04-01T10:00:00Z';
  for (const action of [
    { kind: 'finish' },
    { kind: 'start', next: { roastDate: null } },
  ] as const) {
    assert.deepEqual(refusal(changeBag(db, 'cof_mine', 'usr_me', action, now)), [
      409,
      'Take the bag out of the freezer first',
    ]);
  }
  freezer(db, { kind: 'takeOut', thawedOn: '2026-03-30' });
  assert.ok(changeBag(db, 'cof_mine', 'usr_me', { kind: 'finish' }, now).ok);
  assert.deepEqual(refusal(freezer(db, { kind: 'freeze', frozenOn: '2026-04-01' })), [
    409,
    "A finished bag can't go in the freezer",
  ]);
});

test('a new bag files the freezer history under the bag it replaces', () => {
  const db = bench();
  freezer(db, { kind: 'freeze', frozenOn: '2026-03-10' });
  freezer(db, { kind: 'takeOut', thawedOn: '2026-03-20' });
  const next = changeBag(
    db,
    'cof_mine',
    'usr_me',
    { kind: 'start', next: { roastDate: '2026-04-02' } },
    '2026-04-08T09:00:00Z',
  );
  assert.ok(next.ok);
  assert.deepEqual(next.coffee.freezer, []);
  assert.deepEqual(
    next.coffee.pastBags?.map((b) => b.freezer.map((s) => [s.frozenOn, s.thawedOn])),
    [[['2026-03-10', '2026-03-20']]],
  );

  // Past bags are read-only: only the current bag's dates can be corrected.
  const filedId = next.coffee.pastBags?.[0]?.freezer[0]?.id ?? '';
  const correct: FreezerAction = {
    kind: 'correct',
    stintId: filedId,
    frozenOn: '2026-03-11',
    thawedOn: null,
  };
  assert.deepEqual(refusal(freezer(db, correct)), [404, 'Freezer dates not found']);
  assert.deepEqual(refusal(freezer(db, { kind: 'remove', stintId: filedId })), [
    404,
    'Freezer dates not found',
  ]);
});

test('mistaken freezer dates can be corrected or removed', () => {
  const db = bench();
  freezer(db, { kind: 'freeze', frozenOn: '2026-03-10' });
  freezer(db, { kind: 'takeOut', thawedOn: '2026-03-20' });
  freezer(db, { kind: 'freeze', frozenOn: '2026-03-25' });
  const [first, second] = coffeeFor(db, 'cof_mine', 'usr_me')?.freezer ?? [];
  assert.ok(first && second);

  const fixed = freezer(db, {
    kind: 'correct',
    stintId: first.id,
    frozenOn: '2026-03-08',
    thawedOn: '2026-03-18',
  });
  assert.ok(fixed.ok);
  assert.deepEqual(
    refusal(
      freezer(db, {
        kind: 'correct',
        stintId: first.id,
        frozenOn: '2026-03-08',
        thawedOn: '2026-03-28',
      }),
    ),
    [409, 'Those dates overlap another time in the freezer'],
  );

  assert.ok(freezer(db, { kind: 'remove', stintId: second.id }).ok);
  assert.deepEqual(dates(db), [['2026-03-08', '2026-03-18']]);
});

test("nobody can touch someone else's freezer, or learn it from a refusal", () => {
  const db = bench();
  freezer(db, { kind: 'freeze', frozenOn: '2026-03-10' });
  const [stint] = coffeeFor(db, 'cof_mine', 'usr_me')?.freezer ?? [];
  assert.ok(stint);
  const attempts: FreezerAction[] = [
    { kind: 'freeze', frozenOn: '2026-03-12' },
    { kind: 'takeOut', thawedOn: '2026-03-12' },
    { kind: 'correct', stintId: stint.id, frozenOn: '2026-03-11', thawedOn: null },
    { kind: 'remove', stintId: stint.id },
  ];
  for (const action of attempts) {
    assert.deepEqual(refusal(freezer(db, action, 'usr_them')), [404, 'Coffee not found']);
  }
  assert.deepEqual(
    refusal(changeBag(db, 'cof_mine', 'usr_them', { kind: 'finish' }, '2026-04-01')),
    [404, 'Coffee not found'],
    'a frozen bag is not revealed by a 409',
  );
  assert.deepEqual(dates(db), [['2026-03-10', null]]);
});

test('freezer history is only ever shown to the owner', () => {
  const db = bench();
  freezer(db, { kind: 'freeze', frozenOn: '2026-03-10' });
  assert.deepEqual(
    publicCoffees(db, 'usr_me', {})
      .find((c) => c.id === 'cof_mine')
      ?.freezer.map((s) => s.frozenOn),
    ['2026-03-10'],
    'the owner sees it in the shared library too',
  );
  for (const seen of [
    coffeeFor(db, 'cof_mine', 'usr_them'),
    coffeeFor(db, 'cof_mine', undefined),
    publicCoffees(db, 'usr_them', {}).find((c) => c.id === 'cof_mine'),
  ]) {
    assert.deepEqual(seen?.freezer, []);
  }
});

test('deleting a coffee takes its freezer history with it', () => {
  const db = bench();
  freezer(db, { kind: 'freeze', frozenOn: '2026-03-10' });
  db.prepare("DELETE FROM coffees WHERE id = 'cof_mine'").run();
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM coffee_freezer_stints').get() as {
    n: number;
  };
  assert.equal(n, 0);
});
