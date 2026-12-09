import { describe, expect, it } from 'vitest';
import type { Coffee, Shot } from '@brewlab/shared';
import { bagsOf, freshness, peakWindow, shotDay, shotsByBag } from '../bags';

const coffee = (over: Partial<Coffee> = {}) =>
  ({
    id: 'cof_1',
    createdAt: '2026-03-05T08:00:00Z',
    roastDate: '2026-04-02',
    finishedAt: null,
    bagOpenedAt: '2026-04-08T09:00:00Z',
    pastBags: [
      {
        id: 'bag_2',
        roastDate: '2026-03-20',
        openedAt: '2026-03-25T09:00:00Z',
        finishedAt: '2026-04-08T09:00:00Z',
      },
      {
        id: 'bag_1',
        roastDate: '2026-03-01',
        openedAt: '2026-03-05T08:00:00Z',
        finishedAt: '2026-03-25T09:00:00Z',
      },
    ],
    ...over,
  }) as Coffee;

const shot = (id: string, brewedAt: string) => ({ id, brewedAt }) as Shot;
const ids = (list: Shot[]) => list.map((s) => s.id);

describe('bags', () => {
  it('lists the current bag first, from its opening, then the past ones', () => {
    const bags = bagsOf(coffee());
    expect(bags.map((b) => [b.key, b.roastDate, b.openedAt])).toEqual([
      ['current', '2026-04-02', '2026-04-08T09:00:00Z'],
      ['bag_2', '2026-03-20', '2026-03-25T09:00:00Z'],
      ['bag_1', '2026-03-01', '2026-03-05T08:00:00Z'],
    ]);
  });

  it('opens a first bag when the coffee was added, and has no past bags for a visitor', () => {
    const bags = bagsOf(coffee({ bagOpenedAt: null, pastBags: undefined }));
    expect(bags).toHaveLength(1);
    expect(bags[0].openedAt).toBe('2026-03-05T08:00:00Z');
  });

  it('puts each shot in the bag that was open when it was brewed', () => {
    const groups = shotsByBag(bagsOf(coffee()), [
      shot('now', '2026-04-10T07:00:00Z'),
      shot('middle', '2026-03-30T07:00:00Z'),
      shot('first', '2026-03-06T07:00:00Z'),
      shot('back-dated', '2026-02-01T07:00:00Z'),
    ]);
    expect(groups.map((g) => [g.bag.key, ids(g.shots)])).toEqual([
      ['current', ['now']],
      ['bag_2', ['middle']],
      ['bag_1', ['first', 'back-dated']],
    ]);
  });

  it("counts a shot's day off roast from its own bag's roast date", () => {
    const [current, past] = bagsOf(coffee());
    const at = (local: string) => new Date(local).toISOString();
    expect(shotDay(current, shot('a', at('2026-04-10T07:30:00')))).toBe(8);
    expect(shotDay(past, shot('b', at('2026-03-30T23:30:00')))).toBe(10);
    expect(shotDay({ ...current, roastDate: null }, shot('c', at('2026-04-10T07:30:00')))).toBe(
      null,
    );
    expect(shotDay(current, shot('d', at('2026-03-30T07:30:00')))).toBe(null);
    expect(shotDay(current, shot('e', at('2026-04-02T07:30:00')))).toBe(0);
  });

  it('reads freshness as resting, in its window, or past its best', () => {
    const peak = peakWindow(null);
    expect(freshness(0, peak)).toBe('resting');
    expect(freshness(4, peak)).toBe('resting');
    expect(freshness(5, peak)).toBe('window');
    expect(freshness(30, peak)).toBe('window');
    expect(freshness(31, peak)).toBe('past');
  });

  it('rests a light roast longer and keeps it longer than a dark one', () => {
    expect(freshness(6, peakWindow('light'))).toBe('resting');
    expect(freshness(6, peakWindow('dark'))).toBe('window');
    expect(freshness(25, peakWindow('light'))).toBe('window');
    expect(freshness(25, peakWindow('dark'))).toBe('past');
  });
});
