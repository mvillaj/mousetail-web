import type { DatabaseSync } from 'node:sqlite';
import type { FreezerStint } from '@brewlab/shared';
import { id } from './db.ts';

export type Refusal = { ok: false; status: 400 | 404 | 409; error: string };

export type FreezerAction =
  | { kind: 'freeze'; frozenOn: string }
  | { kind: 'takeOut'; thawedOn: string }
  | { kind: 'correct'; stintId: string; frozenOn: string; thawedOn: string | null }
  | { kind: 'remove'; stintId: string };

type StintRow = {
  id: string;
  coffee_id: string;
  bag_id: string | null;
  spare_id: string | null;
  frozen_on: string;
  thawed_on: string | null;
};

const toStint = (r: StintRow): FreezerStint => ({
  id: r.id,
  frozenOn: r.frozen_on,
  thawedOn: r.thawed_on,
});

function groupBy(rows: StintRow[], key: (r: StintRow) => string | null) {
  const groups = new Map<string, FreezerStint[]>();
  for (const r of rows) {
    const k = key(r);
    if (k == null) continue;
    groups.set(k, [...(groups.get(k) ?? []), toStint(r)]);
  }
  return groups;
}

export function currentFreezer(db: DatabaseSync, coffeeId: string): FreezerStint[] {
  return (
    db
      .prepare(
        'SELECT * FROM coffee_freezer_stints WHERE coffee_id = ? AND bag_id IS NULL AND spare_id IS NULL ORDER BY frozen_on',
      )
      .all(coffeeId) as StintRow[]
  ).map(toStint);
}

// The current bag's stints for each of the owner's coffees, keyed by coffee id.
export function shelfFreezer(db: DatabaseSync, ownerId: string): Map<string, FreezerStint[]> {
  const rows = db
    .prepare(
      `SELECT s.* FROM coffee_freezer_stints s JOIN coffees c ON c.id = s.coffee_id
       WHERE c.owner_id = ? AND s.bag_id IS NULL AND s.spare_id IS NULL ORDER BY s.frozen_on`,
    )
    .all(ownerId) as StintRow[];
  return groupBy(rows, (r) => r.coffee_id);
}

// Keyed by spare id.
export function shelfSpareFreezer(db: DatabaseSync, ownerId: string): Map<string, FreezerStint[]> {
  const rows = db
    .prepare(
      `SELECT s.* FROM coffee_freezer_stints s JOIN coffees c ON c.id = s.coffee_id
       WHERE c.owner_id = ? AND s.spare_id IS NOT NULL ORDER BY s.frozen_on`,
    )
    .all(ownerId) as StintRow[];
  return groupBy(rows, (r) => r.spare_id);
}

// Keyed by spare id.
export function spareFreezer(db: DatabaseSync, coffeeId: string): Map<string, FreezerStint[]> {
  const rows = db
    .prepare(
      'SELECT * FROM coffee_freezer_stints WHERE coffee_id = ? AND spare_id IS NOT NULL ORDER BY frozen_on',
    )
    .all(coffeeId) as StintRow[];
  return groupBy(rows, (r) => r.spare_id);
}

// Past bags' stints, keyed by bag id.
export function pastBagFreezer(db: DatabaseSync, coffeeId: string): Map<string, FreezerStint[]> {
  const rows = db
    .prepare(
      'SELECT * FROM coffee_freezer_stints WHERE coffee_id = ? AND bag_id IS NOT NULL ORDER BY frozen_on',
    )
    .all(coffeeId) as StintRow[];
  return groupBy(rows, (r) => r.bag_id);
}

// False when the coffee is not the owner's, so a stranger learns nothing from it.
export function isFrozen(db: DatabaseSync, coffeeId: string, ownerId: string): boolean {
  return (
    db
      .prepare(
        `SELECT 1 FROM coffee_freezer_stints s JOIN coffees c ON c.id = s.coffee_id
         WHERE s.coffee_id = ? AND c.owner_id = ? AND s.bag_id IS NULL AND s.spare_id IS NULL
           AND s.thawed_on IS NULL`,
      )
      .get(coffeeId, ownerId) != null
  );
}

// Days are half-open, so a bag taken out and refrozen on the same day does not overlap itself.
const STILL_FROZEN = '9999-12-31';
function overlaps(a: Omit<FreezerStint, 'id'>, b: Omit<FreezerStint, 'id'>) {
  return a.frozenOn < (b.thawedOn ?? STILL_FROZEN) && b.frozenOn < (a.thawedOn ?? STILL_FROZEN);
}

// The API accepts any roast date string; only a leading YYYY-MM-DD bounds the freezer.
const roastDay = (roastDate: string | null) =>
  roastDate && /^\d{4}-\d{2}-\d{2}/.test(roastDate) ? roastDate.slice(0, 10) : null;

// True when moving the open bag's roast date here would put it after a day the bag was frozen,
// which every freezer write refuses: the bag could then never come out.
export function roastedAfterFreezing(db: DatabaseSync, coffeeId: string, roastDate: string | null) {
  const roasted = roastDay(roastDate);
  return roasted != null && currentFreezer(db, coffeeId).some((s) => s.frozenOn < roasted);
}

type Target = { roast_date: string | null; finished_at: string | null };

// A spare is sealed, so never finished.
function target(db: DatabaseSync, coffeeId: string, ownerId: string, spareId: string | null) {
  return (
    spareId
      ? db
          .prepare(
            `SELECT s.roast_date, NULL AS finished_at FROM coffee_spare_bags s
             JOIN coffees c ON c.id = s.coffee_id
             WHERE s.id = ? AND s.coffee_id = ? AND c.owner_id = ?`,
          )
          .get(spareId, coffeeId, ownerId)
      : db
          .prepare('SELECT roast_date, finished_at FROM coffees WHERE id = ? AND owner_id = ?')
          .get(coffeeId, ownerId)
  ) as Target | undefined;
}

// Dates arrive validated by the shared schemas. Every write MUST match owner_id.
export function changeStints(
  db: DatabaseSync,
  coffeeId: string,
  ownerId: string,
  action: FreezerAction,
  spareId: string | null = null,
): { ok: true } | Refusal {
  const bag = target(db, coffeeId, ownerId, spareId);
  if (!bag) {
    return { ok: false, status: 404, error: spareId ? 'Bag not found' : 'Coffee not found' };
  }

  const roasted = roastDay(bag.roast_date);
  const finished = bag.finished_at != null;
  const stints = spareId
    ? (spareFreezer(db, coffeeId).get(spareId) ?? [])
    : currentFreezer(db, coffeeId);
  const open = stints.find((s) => s.thawedOn == null);

  function refuse(candidate: Omit<FreezerStint, 'id'>, replacing?: string): Refusal | null {
    if (roasted && candidate.frozenOn < roasted) {
      return { ok: false, status: 400, error: "Freeze date can't be before the roast date" };
    }
    if (candidate.thawedOn == null && finished) {
      return { ok: false, status: 409, error: "A finished bag can't go in the freezer" };
    }
    if (stints.some((s) => s.id !== replacing && overlaps(s, candidate))) {
      return { ok: false, status: 409, error: 'Those dates overlap another time in the freezer' };
    }
    return null;
  }

  switch (action.kind) {
    case 'freeze': {
      if (open) return { ok: false, status: 409, error: 'This bag is already in the freezer' };
      const refusal = refuse({ frozenOn: action.frozenOn, thawedOn: null });
      if (refusal) return refusal;
      db.prepare(
        'INSERT INTO coffee_freezer_stints (id, coffee_id, bag_id, spare_id, frozen_on, thawed_on) VALUES (?, ?, NULL, ?, ?, NULL)',
      ).run(id('frz'), coffeeId, spareId, action.frozenOn);
      return { ok: true };
    }
    case 'takeOut': {
      if (!open) return { ok: false, status: 409, error: "This bag isn't in the freezer" };
      if (action.thawedOn < open.frozenOn) {
        return { ok: false, status: 400, error: "Take-out date can't be before the freeze date" };
      }
      const refusal = refuse({ frozenOn: open.frozenOn, thawedOn: action.thawedOn }, open.id);
      if (refusal) return refusal;
      db.prepare('UPDATE coffee_freezer_stints SET thawed_on = ? WHERE id = ?').run(
        action.thawedOn,
        open.id,
      );
      return { ok: true };
    }
    case 'correct': {
      if (!stints.some((s) => s.id === action.stintId)) {
        return { ok: false, status: 404, error: 'Freezer dates not found' };
      }
      const refusal = refuse(
        { frozenOn: action.frozenOn, thawedOn: action.thawedOn },
        action.stintId,
      );
      if (refusal) return refusal;
      db.prepare('UPDATE coffee_freezer_stints SET frozen_on = ?, thawed_on = ? WHERE id = ?').run(
        action.frozenOn,
        action.thawedOn,
        action.stintId,
      );
      return { ok: true };
    }
    case 'remove': {
      if (!stints.some((s) => s.id === action.stintId)) {
        return { ok: false, status: 404, error: 'Freezer dates not found' };
      }
      db.prepare('DELETE FROM coffee_freezer_stints WHERE id = ?').run(action.stintId);
      return { ok: true };
    }
  }
}
