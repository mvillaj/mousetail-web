import type { Coffee, RoastLevel, Shot } from '@brewlab/shared';
import { daysOffRoast } from './format';

export interface Bag {
  key: string;
  current: boolean;
  roastDate: string | null;
  openedAt: string;
  finishedAt: string | null;
}

export function bagsOf(coffee: Coffee): Bag[] {
  return [
    {
      key: 'current',
      current: true,
      roastDate: coffee.roastDate,
      openedAt: coffee.bagOpenedAt ?? coffee.createdAt,
      finishedAt: coffee.finishedAt,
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

// Null before the roast date too: back-dated shots or an edited roast date.
export function shotDay(bag: Bag, shot: Shot): number | null {
  const day = daysOffRoast(bag.roastDate, Date.parse(shot.brewedAt));
  return day != null && day >= 0 ? day : null;
}
