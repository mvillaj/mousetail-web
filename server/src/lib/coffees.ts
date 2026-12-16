import type { DatabaseSync } from 'node:sqlite';
import { DIALED_IN_MIN_RATING, type Coffee, type FreezerStint } from '@brewlab/shared';
import { finishBag, pastBags, reopenBag, startBag } from './bags.ts';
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
  return (
    db.prepare(`${SELECT} WHERE c.owner_id = ? ORDER BY c.created_at DESC`).all(ownerId) as any[]
  ).map((r) => ({ ...toCoffee(r), freezer: freezer.get(r.id) ?? [] }));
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
    .all(...params) as any[];
  // The viewer's own coffees show their bag here too, freezer included, as on their shelf.
  const freezer = viewerId ? shelfFreezer(db, viewerId) : new Map<string, FreezerStint[]>();
  return rows.map((r) => forViewer({ ...toCoffee(r), freezer: freezer.get(r.id) ?? [] }, viewerId));
}

// One coffee as `viewerId` may see it: their own, or a public one. Null otherwise.
export function coffeeFor(
  db: DatabaseSync,
  coffeeId: string,
  viewerId: string | undefined,
): Coffee | null {
  const row = db.prepare(`${SELECT} WHERE c.id = ?`).get(coffeeId) as any;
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

// The owner's detail read: the current bag's freezer stints and every past bag.
function withBags(db: DatabaseSync, coffee: Coffee): Coffee {
  return {
    ...coffee,
    freezer: currentFreezer(db, coffee.id),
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

export type BagAction =
  { kind: 'finish' } | { kind: 'reopen' } | { kind: 'start'; roastDate: string | null };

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
  const done =
    action.kind === 'finish'
      ? finishBag(db, coffeeId, ownerId, now)
      : action.kind === 'reopen'
        ? reopenBag(db, coffeeId, ownerId)
        : startBag(db, coffeeId, ownerId, action.roastDate, now);
  return done ? { ok: true, coffee: ownCoffee(db, coffeeId) } : NOT_FOUND;
}

export function changeFreezer(
  db: DatabaseSync,
  coffeeId: string,
  ownerId: string,
  action: FreezerAction,
): BagResult {
  const result = changeStints(db, coffeeId, ownerId, action);
  return result.ok ? { ok: true, coffee: ownCoffee(db, coffeeId) } : result;
}
