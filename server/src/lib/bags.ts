import type { DatabaseSync } from 'node:sqlite';
import type { CoffeeBag } from '@brewlab/shared';
import { id } from './db.ts';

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

export function startBag(
  db: DatabaseSync,
  coffeeId: string,
  ownerId: string,
  roastDate: string | null,
  now: string,
) {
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
  if (!current) return false;

  // Atomic, or the filed bag would also show as the current one.
  db.exec('BEGIN');
  try {
    db.prepare(
      'INSERT INTO coffee_bags (id, coffee_id, roast_date, opened_at, finished_at) VALUES (?, ?, ?, ?, ?)',
    ).run(
      id('bag'),
      coffeeId,
      current.roast_date,
      current.bag_opened_at ?? current.created_at,
      current.finished_at ?? now,
    );
    db.prepare(
      'UPDATE coffees SET roast_date = ?, bag_opened_at = ?, finished_at = NULL WHERE id = ?',
    ).run(roastDate, now, coffeeId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return true;
}

export function pastBags(db: DatabaseSync, coffeeId: string): CoffeeBag[] {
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
  }));
}
