import type { DatabaseSync } from 'node:sqlite';
import type { CoffeeBag, SpareBag } from '@brewlab/shared';
import { id } from './db.ts';
import { pastBagFreezer, shelfSpareFreezer, spareFreezer, type Refusal } from './freezer.ts';

// Every write MUST match owner_id; false means not theirs or missing.

export function finishBag(db: DatabaseSync, coffeeId: string, ownerId: string, now: string) {
  const { changes } = db
    .prepare(
      'UPDATE coffees SET finished_at = COALESCE(finished_at, ?) WHERE id = ? AND owner_id = ?',
    )
    .run(now, coffeeId, ownerId);
  return Number(changes) > 0;
}

export function reopenBag(db: DatabaseSync, coffeeId: string, ownerId: string) {
  const { changes } = db
    .prepare('UPDATE coffees SET finished_at = NULL WHERE id = ? AND owner_id = ?')
    .run(coffeeId, ownerId);
  return Number(changes) > 0;
}

// The next bag: a fresh one by its roast date, or a spare. A frozen spare comes out on thawedOn.
export type NextBag = { roastDate: string | null } | { spareId: string; thawedOn: string | null };

type SpareRow = { id: string; coffee_id: string; roast_date: string | null; added_at: string };

export function startBag(
  db: DatabaseSync,
  coffeeId: string,
  ownerId: string,
  next: NextBag,
  now: string,
): { ok: true } | Refusal {
  const current = db
    .prepare(
      'SELECT roast_date, bag_opened_at, created_at, finished_at FROM coffees WHERE id = ? AND owner_id = ?',
    )
    .get(coffeeId, ownerId) as
    | {
        roast_date: string | null;
        bag_opened_at: string | null;
        created_at: string;
        finished_at: string | null;
      }
    | undefined;
  if (!current) return { ok: false, status: 404, error: 'Coffee not found' };

  let roastDate: string | null;
  let spare: { id: string; openStint: string | null; thawedOn: string | null } | null = null;
  if ('spareId' in next) {
    const row = db
      .prepare('SELECT roast_date FROM coffee_spare_bags WHERE id = ? AND coffee_id = ?')
      .get(next.spareId, coffeeId) as { roast_date: string | null } | undefined;
    if (!row) return { ok: false, status: 404, error: 'Bag not found' };
    const open = (spareFreezer(db, coffeeId).get(next.spareId) ?? []).find(
      (s) => s.thawedOn == null,
    );
    if (open && !next.thawedOn) {
      return { ok: false, status: 400, error: 'Say when the bag came out of the freezer' };
    }
    if (open && next.thawedOn && next.thawedOn < open.frozenOn) {
      return { ok: false, status: 400, error: "Take-out date can't be before the freeze date" };
    }
    roastDate = row.roast_date;
    spare = { id: next.spareId, openStint: open?.id ?? null, thawedOn: next.thawedOn };
  } else {
    roastDate = next.roastDate;
  }

  // Atomic, or the filed bag would also show as the current one.
  const filed = id('bag');
  db.exec('BEGIN');
  try {
    db.prepare(
      'INSERT INTO coffee_bags (id, coffee_id, roast_date, opened_at, finished_at) VALUES (?, ?, ?, ?, ?)',
    ).run(
      filed,
      coffeeId,
      current.roast_date,
      current.bag_opened_at ?? current.created_at,
      current.finished_at ?? now,
    );
    db.prepare(
      'UPDATE coffee_freezer_stints SET bag_id = ? WHERE coffee_id = ? AND bag_id IS NULL AND spare_id IS NULL',
    ).run(filed, coffeeId);
    if (spare) {
      if (spare.openStint) {
        db.prepare('UPDATE coffee_freezer_stints SET thawed_on = ? WHERE id = ?').run(
          spare.thawedOn,
          spare.openStint,
        );
      }
      // Before the delete: the spare's stints MUST NOT cascade away with it.
      db.prepare('UPDATE coffee_freezer_stints SET spare_id = NULL WHERE spare_id = ?').run(
        spare.id,
      );
      db.prepare('DELETE FROM coffee_spare_bags WHERE id = ?').run(spare.id);
    }
    db.prepare(
      'UPDATE coffees SET roast_date = ?, bag_opened_at = ?, finished_at = NULL WHERE id = ?',
    ).run(roastDate, now, coffeeId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { ok: true };
}

export interface NewSpare {
  roastDate: string | null;
  frozenOn: string | null;
}

export function addSpare(
  db: DatabaseSync,
  coffeeId: string,
  ownerId: string,
  spare: NewSpare,
  now: string,
): boolean {
  const owned = db
    .prepare('SELECT 1 FROM coffees WHERE id = ? AND owner_id = ?')
    .get(coffeeId, ownerId);
  if (!owned) return false;
  const spareId = id('spr');
  db.exec('BEGIN');
  try {
    db.prepare(
      'INSERT INTO coffee_spare_bags (id, coffee_id, roast_date, added_at) VALUES (?, ?, ?, ?)',
    ).run(spareId, coffeeId, spare.roastDate, now);
    if (spare.frozenOn) {
      db.prepare(
        'INSERT INTO coffee_freezer_stints (id, coffee_id, bag_id, spare_id, frozen_on, thawed_on) VALUES (?, ?, NULL, ?, ?, NULL)',
      ).run(id('frz'), coffeeId, spareId, spare.frozenOn);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return true;
}

// Its freezer stints go with it.
export function removeSpare(db: DatabaseSync, coffeeId: string, ownerId: string, spareId: string) {
  const { changes } = db
    .prepare(
      `DELETE FROM coffee_spare_bags WHERE id = ? AND coffee_id = ?
       AND coffee_id IN (SELECT id FROM coffees WHERE owner_id = ?)`,
    )
    .run(spareId, coffeeId, ownerId);
  return Number(changes) > 0;
}

const toSpare = (r: SpareRow, freezer: Map<string, SpareBag['freezer']>): SpareBag => ({
  id: r.id,
  roastDate: r.roast_date,
  addedAt: r.added_at,
  freezer: freezer.get(r.id) ?? [],
});

export function spareBags(db: DatabaseSync, coffeeId: string): SpareBag[] {
  const freezer = spareFreezer(db, coffeeId);
  return (
    db
      .prepare('SELECT * FROM coffee_spare_bags WHERE coffee_id = ? ORDER BY added_at, id')
      .all(coffeeId) as SpareRow[]
  ).map((r) => toSpare(r, freezer));
}

// Every spare on the owner's shelf, keyed by coffee id.
export function shelfSpares(db: DatabaseSync, ownerId: string): Map<string, SpareBag[]> {
  const freezer = shelfSpareFreezer(db, ownerId);
  const rows = db
    .prepare(
      `SELECT s.* FROM coffee_spare_bags s JOIN coffees c ON c.id = s.coffee_id
       WHERE c.owner_id = ? ORDER BY s.added_at, s.id`,
    )
    .all(ownerId) as SpareRow[];
  const byCoffee = new Map<string, SpareBag[]>();
  for (const r of rows)
    byCoffee.set(r.coffee_id, [...(byCoffee.get(r.coffee_id) ?? []), toSpare(r, freezer)]);
  return byCoffee;
}

export function pastBags(db: DatabaseSync, coffeeId: string): CoffeeBag[] {
  const freezer = pastBagFreezer(db, coffeeId);
  return (
    db
      .prepare(
        'SELECT id, roast_date, opened_at, finished_at FROM coffee_bags WHERE coffee_id = ? ORDER BY finished_at DESC, opened_at DESC',
      )
      .all(coffeeId) as {
      id: string;
      roast_date: string | null;
      opened_at: string;
      finished_at: string;
    }[]
  ).map((r) => ({
    id: r.id,
    roastDate: r.roast_date,
    openedAt: r.opened_at,
    finishedAt: r.finished_at,
    freezer: freezer.get(r.id) ?? [],
  }));
}
