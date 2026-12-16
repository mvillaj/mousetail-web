import type { Coffee, FreezerStint, RoastLevel, Shot } from '@brewlab/shared';
import { daysOffRoast } from './format';

export interface Bag {
  key: string;
  current: boolean;
  roastDate: string | null;
  openedAt: string;
  finishedAt: string | null;
  freezer: FreezerStint[];
}

export function bagsOf(coffee: Coffee): Bag[] {
  return [
    {
      key: 'current',
      current: true,
      roastDate: coffee.roastDate,
      openedAt: coffee.bagOpenedAt ?? coffee.createdAt,
      finishedAt: coffee.finishedAt,
      freezer: coffee.freezer,
    },
    ...(coffee.pastBags ?? []).map((b) => ({ ...b, key: b.id, current: false })),
  ];
}

// Shots have no bag id: each goes to the newest bag opened by its brewedAt, else the oldest.
export function shotsByBag(bags: readonly Bag[], shots: readonly Shot[]) {
  const groups = bags.map((bag) => ({ bag, shots: [] as Shot[] }));
  if (!groups.length) return groups;
  const byOpening = [...groups].sort((a, b) =>
    a.bag.openedAt < b.bag.openedAt ? 1 : a.bag.openedAt > b.bag.openedAt ? -1 : 0,
  );
  for (const shot of shots) {
    const at = Date.parse(shot.brewedAt);
    const group =
      byOpening.find((g) => Date.parse(g.bag.openedAt) <= at) ?? byOpening[byOpening.length - 1];
    group.shots.push(shot);
  }
  return groups;
}

// Espresso rules of thumb, in days off roast. Lighter roasts degas slower: they need longer rest and keep longer.
export type Freshness = 'resting' | 'window' | 'past';
export interface PeakWindow {
  opens: number;
  closes: number;
}

const PEAK_BY_ROAST: Record<RoastLevel, PeakWindow> = {
  light: { opens: 8, closes: 42 },
  'medium-light': { opens: 7, closes: 35 },
  medium: { opens: 5, closes: 28 },
  'medium-dark': { opens: 4, closes: 21 },
  dark: { opens: 3, closes: 18 },
};
// For a bag with no roast level: rest ~5 days, best within a month.
const PEAK_UNKNOWN: PeakWindow = { opens: 5, closes: 30 };

export function peakWindow(roastLevel: RoastLevel | null): PeakWindow {
  return roastLevel ? PEAK_BY_ROAST[roastLevel] : PEAK_UNKNOWN;
}

export function freshness(days: number, peak: PeakWindow): Freshness {
  return days < peak.opens ? 'resting' : days > peak.closes ? 'past' : 'window';
}

export const FRESHNESS_LABEL: Record<Freshness, string> = {
  resting: 'Still resting',
  window: 'In its window',
  past: 'Past its best',
};

export interface BagAge {
  // Days off roast with freezer time left out: what freshness is judged by.
  days: number;
  sinceRoast: number;
  frozenDays: number;
  inFreezer: boolean;
}

// Freezing slows staling; pausing the count while frozen is a rule of thumb, not a measurement.
// Only stints begun by `at` count, so an old shot ignores later trips to the freezer.
// Null without a readable roast date.
export function bagAge(
  bag: Pick<Bag, 'roastDate' | 'freezer'>,
  at: number = Date.now(),
): BagAge | null {
  const sinceRoast = daysOffRoast(bag.roastDate, at);
  if (sinceRoast == null) return null;
  // Freezer dates as days off roast, on the same local calendar.
  const dayOf = (date: string) => daysOffRoast(bag.roastDate, new Date(`${date}T00:00`).getTime());
  let frozenDays = 0;
  let inFreezer = false;
  for (const stint of bag.freezer) {
    const from = dayOf(stint.frozenOn);
    const to = stint.thawedOn == null ? Infinity : dayOf(stint.thawedOn);
    if (from == null || to == null || from > sinceRoast) continue;
    // A bag is out on the day it is taken out.
    if (to > sinceRoast) inFreezer = true;
    // Days frozen before the roast date are no age to take back.
    frozenDays += Math.max(0, Math.min(to, sinceRoast) - Math.max(from, 0));
  }
  return { days: sinceRoast - frozenDays, sinceRoast, frozenDays, inFreezer };
}

// Null before the roast date too: back-dated shots or an edited roast date.
export function shotDay(bag: Bag, shot: Shot): number | null {
  const age = bagAge(bag, Date.parse(shot.brewedAt));
  return age && age.sinceRoast >= 0 ? age.days : null;
}
