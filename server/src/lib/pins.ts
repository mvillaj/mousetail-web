import type { DatabaseSync } from 'node:sqlite';
import type { Coffee } from '@brewlab/shared';

// False, changing nothing, unless it is the owner's coffee. Re-pinning moves it back to the top.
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

// A pin is personal: anyone but the owner sees the coffee unpinned.
export function forViewer(coffee: Coffee, viewerId: string | undefined): Coffee {
  return coffee.ownerId === viewerId ? coffee : { ...coffee, pinnedAt: null };
}
