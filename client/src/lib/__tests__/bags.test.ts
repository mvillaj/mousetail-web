import { describe, expect, it } from 'vitest';
import type { Coffee, Shot } from '@brewlab/shared';
import { bagAge, bagsOf, freshness, peakWindow, shotDay, shotsByBag } from '../bags';

const coffee = (over: Partial<Coffee> = {}) =>
  ({
    id: 'cof_1',
    createdAt: '2026-03-05T08:00:00Z',
    roastDate: '2026-04-02',
    finishedAt: null,
    bagOpenedAt: '2026-04-08T09:00:00Z',
    freezer: [],
    pastBags: [
      {
        id: 'bag_2',
        roastDate: '2026-03-20',
        openedAt: '2026-03-25T09:00:00Z',
        finishedAt: '2026-04-08T09:00:00Z',
        freezer: [],
      },
      {
        id: 'bag_1',
        roastDate: '2026-03-01',
        openedAt: '2026-03-05T08:00:00Z',
        finishedAt: '2026-03-25T09:00:00Z',
        freezer: [],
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

  describe('age with freezer time left out', () => {
    // Roasted 2 April; local times, as the dates are local calendar days.
    const roastDate = '2026-04-02';
    const on = (day: string) => new Date(`${day}T08:00`).getTime();
    const stint = (frozenOn: string, thawedOn: string | null) => ({
      id: `frz_${frozenOn}`,
      frozenOn,
      thawedOn,
    });
    const age = (freezer: ReturnType<typeof stint>[], day: string) =>
      bagAge({ roastDate, freezer }, on(day));

    it('is the plain age off roast for a bag never frozen', () => {
      expect(age([], '2026-05-01')).toEqual({
        days: 29,
        sinceRoast: 29,
        frozenDays: 0,
        inFreezer: false,
      });
    });

    it('holds at the age it went in while the bag is in the freezer', () => {
      const frozen = [stint('2026-04-12', null)];
      expect(age(frozen, '2026-04-12')).toMatchObject({ days: 10, inFreezer: true });
      expect(age(frozen, '2026-05-01')).toEqual({
        days: 10,
        sinceRoast: 29,
        frozenDays: 19,
        inFreezer: true,
      });
    });

    it('picks up again from the day the bag comes out', () => {
      const thawed = [stint('2026-04-12', '2026-04-22')];
      expect(age(thawed, '2026-04-22')).toMatchObject({ days: 10, inFreezer: false });
      expect(age(thawed, '2026-05-01')).toMatchObject({ days: 19, frozenDays: 10 });
    });

    it('adds up every stint, and counts a same-day stint as no time at all', () => {
      const twice = [
        stint('2026-04-05', '2026-04-08'),
        stint('2026-04-10', '2026-04-10'),
        stint('2026-04-12', '2026-04-20'),
      ];
      expect(age(twice, '2026-05-01')).toMatchObject({ days: 18, frozenDays: 11 });
    });

    it('ignores freezer time that came after the moment asked about', () => {
      const later = [stint('2026-04-12', '2026-04-22')];
      expect(age(later, '2026-04-10')).toMatchObject({ days: 8, inFreezer: false });
      expect(age(later, '2026-04-15')).toMatchObject({ days: 10, inFreezer: true });
    });

    it('takes back no days from before the roast date, if the roast date was moved later', () => {
      expect(age([stint('2026-03-30', '2026-04-05')], '2026-04-10')).toMatchObject({
        days: 5,
        sinceRoast: 8,
        frozenDays: 3,
      });
    });

    it('knows no age without a roast date', () => {
      expect(
        bagAge({ roastDate: null, freezer: [stint('2026-04-12', null)] }, on('2026-05-01')),
      ).toBe(null);
    });

    it("gives each shot its bag's age when it was brewed, freezer time left out", () => {
      const [current] = bagsOf(coffee({ freezer: [stint('2026-04-12', '2026-04-22')] }));
      const at = (local: string) => new Date(local).toISOString();
      expect(shotDay(current, shot('before', at('2026-04-10T07:30:00')))).toBe(8);
      expect(shotDay(current, shot('frozen', at('2026-04-15T07:30:00')))).toBe(10);
      expect(shotDay(current, shot('after', at('2026-05-01T07:30:00')))).toBe(19);
    });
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
