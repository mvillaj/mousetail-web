import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

// rows.ts opens the app's database on import; keep that one in memory too.
process.env.BREWLAB_DB = ':memory:';
const { runMigrations } = await import('../migrate.ts');
const { coffeeFor, pinCoffee, publicCoffees, shelfOf } = await import('../coffees.ts');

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
  const add = (id: string, owner: string, createdAt: string, isPublic: 0 | 1) =>
    db
      .prepare(
        'INSERT INTO coffees (id, owner_id, name, roaster, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(id, owner, id, 'Roaster', isPublic, createdAt);
  add('cof_old', 'usr_me', '2026-01-01', 1);
  add('cof_new', 'usr_me', '2026-03-01', 0);
  add('cof_theirs', 'usr_them', '2026-02-01', 1);
  return db;
}

test('the shelf stays newest first with a pin, so the shot forms still default to the newest bag', () => {
  const db = bench();
  pinCoffee(db, 'cof_old', 'usr_me', true, '2026-04-01');
  const shelf = shelfOf(db, 'usr_me');
  assert.deepEqual(
    shelf.map((c) => c.id),
    ['cof_new', 'cof_old'],
  );
  assert.equal(shelf[1].pinnedAt, '2026-04-01');
});

test('an owner gets the pinned coffee back; anyone else gets nothing and changes nothing', () => {
  const db = bench();
  assert.equal(pinCoffee(db, 'cof_new', 'usr_me', true, '2026-04-01')?.pinnedAt, '2026-04-01');
  assert.equal(pinCoffee(db, 'cof_new', 'usr_me', false, '2026-04-02')?.pinnedAt, null);
  assert.equal(pinCoffee(db, 'cof_theirs', 'usr_me', true, '2026-04-01'), null);
  assert.equal(pinCoffee(db, 'cof_missing', 'usr_me', true, '2026-04-01'), null);
  assert.equal(coffeeFor(db, 'cof_theirs', 'usr_them')?.pinnedAt, null);
});

test('the public library and a coffee page show a pin to its owner and to nobody else', () => {
  const db = bench();
  pinCoffee(db, 'cof_old', 'usr_me', true, '2026-04-01');

  const pinIn = (list: { id: string; pinnedAt: string | null }[]) =>
    list.find((c) => c.id === 'cof_old')?.pinnedAt;
  assert.equal(pinIn(publicCoffees(db, 'usr_me', {})), '2026-04-01');
  assert.equal(pinIn(publicCoffees(db, 'usr_them', {})), null);
  assert.equal(pinIn(publicCoffees(db, undefined, {})), null);

  assert.equal(coffeeFor(db, 'cof_old', 'usr_me')?.pinnedAt, '2026-04-01');
  assert.equal(coffeeFor(db, 'cof_old', 'usr_them')?.pinnedAt, null);
  assert.equal(coffeeFor(db, 'cof_old', undefined)?.pinnedAt, null);
});

test('a private coffee stays private, pinned or not', () => {
  const db = bench();
  pinCoffee(db, 'cof_new', 'usr_me', true, '2026-04-01');
  assert.equal(coffeeFor(db, 'cof_new', 'usr_them'), null);
  assert.equal(coffeeFor(db, 'cof_new', undefined), null);
  assert.equal(coffeeFor(db, 'cof_new', 'usr_me')?.id, 'cof_new');
});

test('the public library leaves out your own coffees only when you ask it to', () => {
  const db = bench();
  const ids = (list: { id: string }[]) => list.map((c) => c.id).sort();
  assert.deepEqual(ids(publicCoffees(db, 'usr_me', {})), ['cof_old', 'cof_theirs']);
  assert.deepEqual(ids(publicCoffees(db, 'usr_me', { hideMine: true })), ['cof_theirs']);
  // Signed out there is nothing of yours to hide.
  assert.deepEqual(ids(publicCoffees(db, undefined, { hideMine: true })), [
    'cof_old',
    'cof_theirs',
  ]);
});

test('the public library points to your clone of a coffee, for you alone', () => {
  const db = bench();
  db.prepare(
    'INSERT INTO coffees (id, owner_id, name, roaster, is_public, cloned_from_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run('cof_copy', 'usr_me', 'cof_theirs', 'Roaster', 0, 'cof_theirs', '2026-05-01');

  const copyOf = (viewer: string | undefined) =>
    publicCoffees(db, viewer, {}).find((c) => c.id === 'cof_theirs')?.myCloneId;
  assert.equal(copyOf('usr_me'), 'cof_copy');
  assert.equal(copyOf('usr_them'), null);
  assert.equal(copyOf(undefined), undefined);
});
