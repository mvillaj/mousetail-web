import type { DatabaseSync } from 'node:sqlite';
import {
  DIALED_IN_MIN_RATING,
  type Coffee,
  type FreezerStint,
  type SpareBag,
} from '@brewlab/shared';
import {
  addSpare,
  finishBag,
  pastBags,
  removeSpare,
  reopenBag,
  shelfSpares,
  spareBags,
  startBag,
  type NewSpare,
  type NextBag,
} from './bags.ts';
import {
  changeStints,
  currentFreezer,
  isFrozen,
  shelfFreezer,
  type FreezerAction,
  type Refusal,
} from './freezer.ts';
import { forViewer, setPinned } from './pins.ts';
import { OWNER_COLUMNS, required, toCoffee } from './rows.ts';

// Visibility and pin rules live here, not in the routes, so they can be tested in memory.

const SELECT = `
  SELECT c.*, ${OWNER_COLUMNS},
         (SELECT COUNT(*) FROM shots s WHERE s.coffee_id = c.id) AS shot_count,
         (SELECT ROUND(AVG(s.rating), 2) FROM shots s WHERE s.coffee_id = c.id AND s.rating IS NOT NULL) AS avg_rating,
         (SELECT COUNT(*) FROM shots s WHERE s.coffee_id = c.id AND s.rating >= ${DIALED_IN_MIN_RATING}) AS well_rated_count,
         (SELECT COUNT(*) FROM coffees k WHERE k.cloned_from_id = c.id) AS clone_count,
         (SELECT p.id FROM coffee_photos p WHERE p.coffee_id = c.id) AS photo_id
  FROM coffees c JOIN users u ON u.id = c.owner_id
`;

// Newest first, not pinned first: the shot forms take the first coffee as the current one.
export function shelfOf(db: DatabaseSync, ownerId: string): Coffee[] {
  const freezer = shelfFreezer(db, ownerId);
  const spares = shelfSpares(db, ownerId);
  return db
    .prepare(`${SELECT} WHERE c.owner_id = ? ORDER BY c.created_at DESC`)
    .all(ownerId)
    .map(toCoffee)
    .map((coffee) => ({
      ...coffee,
      freezer: freezer.get(coffee.id) ?? [],
      spareBags: spares.get(coffee.id) ?? [],
    }));
}

// The shared library, for anyone, signed in or not.
export function publicCoffees(
  db: DatabaseSync,
  viewerId: string | undefined,
  { q = '', roast = '', hideMine = false }: { q?: string; roast?: string; hideMine?: boolean },
): Coffee[] {
  const clauses = ['c.is_public = 1'];
  const params: string[] = [];
  if (hideMine && viewerId) {
    clauses.push('c.owner_id != ?');
    params.push(viewerId);
  }
  if (q) {
    clauses.push('(c.name LIKE ? OR c.roaster LIKE ? OR c.origin LIKE ? OR c.varietal LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (roast) {
    clauses.push('c.roast_level = ?');
    params.push(roast);
  }
  const rows = db
    .prepare(
      `${SELECT} WHERE ${clauses.join(' AND ')} ORDER BY shot_count DESC, c.created_at DESC LIMIT 200`,
    )
    .all(...params);
  // The viewer's own coffees show their bags here too, freezer and spares included, as on their shelf.
  const freezer = viewerId ? shelfFreezer(db, viewerId) : new Map<string, FreezerStint[]>();
  const spares = viewerId ? shelfSpares(db, viewerId) : new Map<string, SpareBag[]>();
  const clones = viewerId ? clonesBy(db, viewerId) : new Map<string, string>();
  return rows.map(toCoffee).map((coffee) =>
    forViewer(
      {
        ...coffee,
        freezer: freezer.get(coffee.id) ?? [],
        spareBags: spares.get(coffee.id) ?? [],
        myCloneId: viewerId ? (clones.get(coffee.id) ?? null) : undefined,
      },
      viewerId,
    ),
  );
}

// The viewer's clones, by the coffee each was cloned from.
export function clonesBy(db: DatabaseSync, userId: string): Map<string, string> {
  const rows = db
    .prepare(
      'SELECT id, cloned_from_id FROM coffees WHERE owner_id = ? AND cloned_from_id IS NOT NULL ORDER BY created_at',
    )
    .all(userId) as { id: string; cloned_from_id: string }[];
  return new Map(rows.map((r) => [r.cloned_from_id, r.id]));
}

// One coffee as `viewerId` may see it: their own, or a public one. Null otherwise.
export function coffeeFor(
  db: DatabaseSync,
  coffeeId: string,
  viewerId: string | undefined,
): Coffee | null {
  const row = db.prepare(`${SELECT} WHERE c.id = ?`).get(coffeeId);
  if (!row || (!row.is_public && row.owner_id !== viewerId)) return null;
  if (row.owner_id === viewerId) return withBags(db, toCoffee(row));
  return forViewer(toCoffee(row), viewerId);
}

export function ownCoffee(db: DatabaseSync, coffeeId: string): Coffee {
  return withBags(
    db,
    toCoffee(required(db.prepare(`${SELECT} WHERE c.id = ?`).get(coffeeId), 'coffee')),
  );
}

// The owner's detail read: the current bag's freezer stints, its spares and every past bag.
function withBags(db: DatabaseSync, coffee: Coffee): Coffee {
  return {
    ...coffee,
    freezer: currentFreezer(db, coffee.id),
    spareBags: spareBags(db, coffee.id),
    pastBags: pastBags(db, coffee.id),
  };
}

// Pins or unpins the owner's own coffee. Null when it isn't theirs, or isn't there.
export function pinCoffee(
  db: DatabaseSync,
  coffeeId: string,
  ownerId: string,
  pinned: boolean,
  now: string,
): Coffee | null {
  return setPinned(db, coffeeId, ownerId, pinned, now) ? ownCoffee(db, coffeeId) : null;
}

export type BagAction = { kind: 'finish' } | { kind: 'reopen' } | { kind: 'start'; next: NextBag };

export type BagResult = { ok: true; coffee: Coffee } | Refusal;

const NOT_FOUND: Refusal = { ok: false, status: 404, error: 'Coffee not found' };

// A bag in the freezer MUST come out before it is finished or replaced.
export function changeBag(
  db: DatabaseSync,
  coffeeId: string,
  ownerId: string,
  action: BagAction,
  now: string,
): BagResult {
  if (action.kind !== 'reopen' && isFrozen(db, coffeeId, ownerId)) {
    return { ok: false, status: 409, error: 'Take the bag out of the freezer first' };
  }
  if (action.kind === 'start') {
    const started = startBag(db, coffeeId, ownerId, action.next, now);
    return started.ok ? { ok: true, coffee: ownCoffee(db, coffeeId) } : started;
  }
  const done =
    action.kind === 'finish'
      ? finishBag(db, coffeeId, ownerId, now)
      : reopenBag(db, coffeeId, ownerId);
  return done ? { ok: true, coffee: ownCoffee(db, coffeeId) } : NOT_FOUND;
}

export type SpareAction = { kind: 'add'; spare: NewSpare } | { kind: 'remove'; spareId: string };

export function changeSpares(
  db: DatabaseSync,
  coffeeId: string,
  ownerId: string,
  action: SpareAction,
  now: string,
): BagResult {
  if (action.kind === 'add') {
    return addSpare(db, coffeeId, ownerId, action.spare, now)
      ? { ok: true, coffee: ownCoffee(db, coffeeId) }
      : NOT_FOUND;
  }
  return removeSpare(db, coffeeId, ownerId, action.spareId)
    ? { ok: true, coffee: ownCoffee(db, coffeeId) }
    : { ok: false, status: 404, error: 'Bag not found' };
}

// spareId targets one of the coffee's spares; null, the current bag.
export function changeFreezer(
  db: DatabaseSync,
  coffeeId: string,
  ownerId: string,
  action: FreezerAction,
  spareId: string | null = null,
): BagResult {
  const result = changeStints(db, coffeeId, ownerId, action, spareId);
  return result.ok ? { ok: true, coffee: ownCoffee(db, coffeeId) } : result;
}
