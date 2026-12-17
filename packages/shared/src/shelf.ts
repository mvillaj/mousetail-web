import type { Coffee } from './types.ts';

const newest = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);

// The day a bag went into the freezer, or null when it is not in there now. The coffee's own
// freezer is its current bag's; a spare has its own.
export function frozenSince(bag: Pick<Coffee, 'freezer'>): string | null {
  return bag.freezer.find((s) => s.thawedOn == null)?.frozenOn ?? null;
}

// Where the coffee's bags are. The open bag decides; once it is finished, the spares do: a sealed
// one puts the coffee back on the shelf, and frozen ones alone put it in the freezer.
// Returns the date that orders the freezer group, latest first.
function placeOf(c: Coffee): { at: 'shelf' } | { at: 'freezer'; since: string } | { at: 'done' } {
  if (c.finishedAt == null) {
    const since = frozenSince(c);
    return since == null ? { at: 'shelf' } : { at: 'freezer', since };
  }
  const spares = c.spareBags.map(frozenSince);
  if (spares.some((since) => since == null)) return { at: 'shelf' };
  const latest = spares.reduce<string | null>((a, b) => (a == null || (b && b > a) ? b : a), null);
  return latest == null ? { at: 'done' } : { at: 'freezer', since: latest };
}

// Only My coffees groups like this; elsewhere stays newest first.
// Coffees in the freezer or finished leave the pins, and keep them for when they come back.
export function splitShelf(coffees: readonly Coffee[]): {
  pinned: Coffee[];
  rest: Coffee[];
  frozen: Coffee[];
  finished: Coffee[];
} {
  const placed = coffees.map((coffee) => ({ coffee, place: placeOf(coffee) }));
  const open = placed.flatMap((p) => (p.place.at === 'shelf' ? [p.coffee] : []));
  const pinned = open
    .filter((c) => c.pinnedAt != null)
    .sort((a, b) => newest(a.pinnedAt!, b.pinnedAt!) || newest(a.createdAt, b.createdAt));
  const rest = open
    .filter((c) => c.pinnedAt == null)
    .sort((a, b) => newest(a.createdAt, b.createdAt));
  const frozen = placed
    .flatMap((p) => (p.place.at === 'freezer' ? [{ coffee: p.coffee, since: p.place.since }] : []))
    .sort((a, b) => newest(a.since, b.since) || newest(a.coffee.createdAt, b.coffee.createdAt))
    .map((f) => f.coffee);
  const finished = placed
    .flatMap((p) =>
      p.place.at === 'done' && p.coffee.finishedAt != null
        ? [{ coffee: p.coffee, finishedAt: p.coffee.finishedAt }]
        : [],
    )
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
