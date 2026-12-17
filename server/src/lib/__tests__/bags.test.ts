import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

// db.ts opens the app's database on import; keep that one in memory too.
process.env.BREWLAB_DB = ':memory:';
const { runMigrations } = await import('../migrate.ts');
const { changeBag, coffeeFor, publicCoffees, shelfOf } = await import('../coffees.ts');

// The coffee a bag change returns, or null when it was refused.
const changed = (...args: Parameters<typeof changeBag>) => {
  const result = changeBag(...args);
  return result.ok ? result.coffee : null;
};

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
  db.prepare(
    `INSERT INTO coffees (id, owner_id, name, roaster, roast_date, is_public, created_at)
     VALUES ('cof_mine', 'usr_me', 'Mine', 'Roaster', '2026-03-01', 1, '2026-03-05T08:00:00Z')`,
  ).run();
  db.prepare(
    `INSERT INTO coffees (id, owner_id, name, roaster, roast_date, is_public, created_at)
     VALUES ('cof_theirs', 'usr_them', 'Theirs', 'Roaster', '2026-03-01', 1, '2026-03-05T08:00:00Z')`,
  ).run();
  return db;
}

test('a coffee starts on an open first bag, with no history', () => {
  const db = bench();
  const c = coffeeFor(db, 'cof_mine', 'usr_me');
  assert.equal(c?.finishedAt, null);
  assert.equal(c?.bagOpenedAt, null);
  assert.deepEqual(c?.pastBags, []);
});

test('an owner finishes a bag, and can put it back', () => {
  const db = bench();
  const done = changed(db, 'cof_mine', 'usr_me', { kind: 'finish' }, '2026-04-01T10:00:00Z');
  assert.equal(done?.finishedAt, '2026-04-01T10:00:00Z');
  assert.equal(done?.roastDate, '2026-03-01');

  changed(db, 'cof_mine', 'usr_me', { kind: 'finish' }, '2026-04-05T10:00:00Z');
  assert.equal(coffeeFor(db, 'cof_mine', 'usr_me')?.finishedAt, '2026-04-01T10:00:00Z');

  const back = changed(db, 'cof_mine', 'usr_me', { kind: 'reopen' }, '2026-04-06T10:00:00Z');
  assert.equal(back?.finishedAt, null);
  assert.deepEqual(back?.pastBags, []);
});

test('a new bag files the open one away, finished now, and counts from its own roast date', () => {
  const db = bench();
  const next = changed(
    db,
    'cof_mine',
    'usr_me',
    { kind: 'start', next: { roastDate: '2026-04-02' } },
    '2026-04-08T09:00:00Z',
  );
  assert.equal(next?.roastDate, '2026-04-02');
  assert.equal(next?.bagOpenedAt, '2026-04-08T09:00:00Z');
  assert.equal(next?.finishedAt, null);
  assert.deepEqual(
    next?.pastBags?.map(({ roastDate, openedAt, finishedAt }) => ({
      roastDate,
      openedAt,
      finishedAt,
    })),
    [
      {
        roastDate: '2026-03-01',
        openedAt: '2026-03-05T08:00:00Z',
        finishedAt: '2026-04-08T09:00:00Z',
      },
    ],
  );
});

test('a new bag after a finished one keeps when that one was finished', () => {
  const db = bench();
  changed(db, 'cof_mine', 'usr_me', { kind: 'finish' }, '2026-04-01T10:00:00Z');
  changed(
    db,
    'cof_mine',
    'usr_me',
    { kind: 'start', next: { roastDate: null } },
    '2026-04-20T10:00:00Z',
  );
  const third = changed(
    db,
    'cof_mine',
    'usr_me',
    { kind: 'start', next: { roastDate: '2026-05-01' } },
    '2026-05-03T10:00:00Z',
  );
  assert.equal(third?.roastDate, '2026-05-01');
  assert.deepEqual(
    third?.pastBags?.map((b) => [b.roastDate, b.openedAt, b.finishedAt]),
    [
      [null, '2026-04-20T10:00:00Z', '2026-05-03T10:00:00Z'],
      ['2026-03-01', '2026-03-05T08:00:00Z', '2026-04-01T10:00:00Z'],
    ],
  );
});

test("nobody can finish, reopen or restock someone else's coffee, or a missing one", () => {
  const db = bench();
  const now = '2026-04-01T10:00:00Z';
  assert.equal(changed(db, 'cof_theirs', 'usr_me', { kind: 'finish' }, now), null);
  assert.equal(changed(db, 'cof_theirs', 'usr_me', { kind: 'reopen' }, now), null);
  assert.equal(
    changed(db, 'cof_theirs', 'usr_me', { kind: 'start', next: { roastDate: '2026-04-01' } }, now),
    null,
  );
  assert.equal(changed(db, 'cof_missing', 'usr_me', { kind: 'finish' }, now), null);

  const theirs = coffeeFor(db, 'cof_theirs', 'usr_them');
  assert.equal(theirs?.finishedAt, null);
  assert.equal(theirs?.roastDate, '2026-03-01');
  assert.deepEqual(theirs?.pastBags, []);
});

test('bag state and history are only ever shown to the owner', () => {
  const db = bench();
  changed(
    db,
    'cof_mine',
    'usr_me',
    { kind: 'start', next: { roastDate: '2026-04-02' } },
    '2026-04-08',
  );
  changed(db, 'cof_mine', 'usr_me', { kind: 'finish' }, '2026-04-30');

  assert.equal(shelfOf(db, 'usr_me')[0]?.finishedAt, '2026-04-30');

  for (const seen of [
    coffeeFor(db, 'cof_mine', 'usr_them'),
    coffeeFor(db, 'cof_mine', undefined),
  ]) {
    assert.equal(seen?.finishedAt, null);
    assert.equal(seen?.bagOpenedAt, null);
    assert.equal(seen?.pastBags, undefined);
  }
  const listed = publicCoffees(db, 'usr_them', {}).find((c) => c.id === 'cof_mine');
  assert.equal(listed?.finishedAt, null);
  assert.equal(listed?.bagOpenedAt, null);
});

test('deleting a coffee takes its bag history with it', () => {
  const db = bench();
  changed(
    db,
    'cof_mine',
    'usr_me',
    { kind: 'start', next: { roastDate: '2026-04-02' } },
    '2026-04-08',
  );
  db.exec('PRAGMA foreign_keys = ON');
  db.prepare("DELETE FROM coffees WHERE id = 'cof_mine'").run();
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM coffee_bags').get() as { n: number };
  assert.equal(n, 0);
});
