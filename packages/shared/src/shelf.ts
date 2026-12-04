import type { Coffee } from './types.ts';

const newest = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);

// Only My coffees groups like this; elsewhere stays newest first. Finished coffees leave the pins.
export function splitShelf(coffees: readonly Coffee[]): {
  pinned: Coffee[];
  rest: Coffee[];
  finished: Coffee[];
} {
  const open = coffees.filter((c) => c.finishedAt == null);
  const pinned = open
    .filter((c) => c.pinnedAt != null)
    .sort((a, b) => newest(a.pinnedAt!, b.pinnedAt!) || newest(a.createdAt, b.createdAt));
  const rest = open
    .filter((c) => c.pinnedAt == null)
    .sort((a, b) => newest(a.createdAt, b.createdAt));
  const finished = coffees
    .flatMap((c) => (c.finishedAt != null ? [{ coffee: c, finishedAt: c.finishedAt }] : []))
    .sort(
      (a, b) =>
        newest(a.finishedAt, b.finishedAt) || newest(a.coffee.createdAt, b.coffee.createdAt),
    )
    .map((f) => f.coffee);
  return { pinned, rest, finished };
}

// `keep` survives finishing, so a form opened on that coffee still lists it.
export function openCoffees<T extends Pick<Coffee, 'id' | 'finishedAt'>>(
  coffees: readonly T[],
  keep?: string | null,
): T[] {
  return coffees.filter((c) => c.finishedAt == null || c.id === keep);
}
