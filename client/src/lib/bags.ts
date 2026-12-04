import type { Coffee, Shot } from '@brewlab/shared';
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

// Espresso rule of thumb, shared with the card's freshness tag: rest ~5 days, best within a month.
export type Freshness = 'resting' | 'window' | 'past';
export const WINDOW_OPENS = 5;
export const WINDOW_CLOSES = 30;

export function freshness(days: number): Freshness {
  return days < WINDOW_OPENS ? 'resting' : days > WINDOW_CLOSES ? 'past' : 'window';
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
