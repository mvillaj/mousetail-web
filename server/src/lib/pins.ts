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

// Pins and bag state, roast date, freezer and spares included, are personal: other viewers MUST NOT see them.
export function forViewer(coffee: Coffee, viewerId: string | undefined): Coffee {
  if (coffee.ownerId === viewerId) return coffee;
  const { pastBags: _personal, ...shared } = coffee;
  return {
    ...shared,
    roastDate: null,
    pinnedAt: null,
    finishedAt: null,
    bagOpenedAt: null,
    freezer: [],
    spareBags: [],
  };
}
