import type { Coffee } from './types.ts';

// Pinned (most recently pinned first), then the rest newest first. Only My coffees groups by pin.
export function splitShelf(coffees: readonly Coffee[]): { pinned: Coffee[]; rest: Coffee[] } {
  const newest = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);
  const pinned = coffees
    .filter((c) => c.pinnedAt != null)
    .sort((a, b) => newest(a.pinnedAt!, b.pinnedAt!) || newest(a.createdAt, b.createdAt));
  const rest = coffees
    .filter((c) => c.pinnedAt == null)
    .sort((a, b) => newest(a.createdAt, b.createdAt));
  return { pinned, rest };
}
