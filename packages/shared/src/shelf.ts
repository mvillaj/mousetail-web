import type { Coffee } from './types.ts';

const newest = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);

// The day the current bag went into the freezer, or null when it is not in there now.
export function frozenSince(coffee: Pick<Coffee, 'freezer'>): string | null {
  return coffee.freezer.find((s) => s.thawedOn == null)?.frozenOn ?? null;
}

// Only My coffees groups like this; elsewhere stays newest first.
// Frozen and finished coffees leave the pins; a frozen one keeps its pin for when it comes out.
export function splitShelf(coffees: readonly Coffee[]): {
  pinned: Coffee[];
  rest: Coffee[];
  frozen: Coffee[];
  finished: Coffee[];
} {
  const open = coffees.filter((c) => c.finishedAt == null && frozenSince(c) == null);
  const pinned = open
    .filter((c) => c.pinnedAt != null)
    .sort((a, b) => newest(a.pinnedAt!, b.pinnedAt!) || newest(a.createdAt, b.createdAt));
  const rest = open
    .filter((c) => c.pinnedAt == null)
    .sort((a, b) => newest(a.createdAt, b.createdAt));
  const frozen = coffees
    .flatMap((c) => {
      const since = c.finishedAt == null ? frozenSince(c) : null;
      return since != null ? [{ coffee: c, since }] : [];
    })
    .sort((a, b) => newest(a.since, b.since) || newest(a.coffee.createdAt, b.coffee.createdAt))
    .map((f) => f.coffee);
  const finished = coffees
    .flatMap((c) => (c.finishedAt != null ? [{ coffee: c, finishedAt: c.finishedAt }] : []))
    .sort(
      (a, b) =>
        newest(a.finishedAt, b.finishedAt) || newest(a.coffee.createdAt, b.coffee.createdAt),
    )
    .map((f) => f.coffee);
  return { pinned, rest, frozen, finished };
}

// Coffees with a bag to brew from: not finished, not in the freezer.
// `keep` survives both, so a form opened on that coffee still lists it.
export function openCoffees<T extends Pick<Coffee, 'id' | 'finishedAt' | 'freezer'>>(
  coffees: readonly T[],
  keep?: string | null,
): T[] {
  return coffees.filter((c) => (c.finishedAt == null && frozenSince(c) == null) || c.id === keep);
}
