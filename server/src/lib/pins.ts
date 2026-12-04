import type { DatabaseSync } from 'node:sqlite';
import type { Coffee } from '@brewlab/shared';

/**
 * Pinning a coffee to the top of its owner's shelf. The database is passed in
 * so this can be tested against an in-memory one.
 */

/**
 * Pins or unpins a coffee for its owner. Only the owner's own coffee matches,
 * so returns false (and changes nothing) for anyone else's, or a missing one.
 * Pinning an already pinned coffee moves it back to the top.
 */
export function setPinned(
  db: DatabaseSync,
  coffeeId: string,
  ownerId: string,
  pinned: boolean,
  now: string,
): boolean {
  const { changes } = db
    .prepare('UPDATE coffees SET pinned_at = ? WHERE id = ? AND owner_id = ?')
    .run(pinned ? now : null, coffeeId, ownerId);
  return Number(changes) > 0;
}

// Pins and bag state are personal: other viewers MUST NOT see them.
export function forViewer(coffee: Coffee, viewerId: string | undefined): Coffee {
  if (coffee.ownerId === viewerId) return coffee;
  const { pastBags: _personal, ...shared } = coffee;
  return { ...shared, pinnedAt: null, finishedAt: null, bagOpenedAt: null };
}
