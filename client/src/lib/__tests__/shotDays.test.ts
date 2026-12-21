import type { Shot } from '@brewlab/shared';
import { describe, expect, it } from 'vitest';
import { byLocalDay } from '../shotDays';

const shotAt = (id: string, brewedAt: Date) => ({ id, brewedAt: brewedAt.toISOString() }) as Shot;

describe('byLocalDay', () => {
  const now = new Date(2026, 11, 20, 12, 0);

  it('groups neighbouring shots of one local day and names today and yesterday', () => {
    const days = byLocalDay(
      [
        shotAt('a', new Date(2026, 11, 20, 9, 0)),
        shotAt('b', new Date(2026, 11, 20, 7, 30)),
        shotAt('c', new Date(2026, 11, 19, 23, 50)),
        shotAt('d', new Date(2026, 11, 15, 8, 0)),
      ],
      now,
    );
    expect(days.map((d) => d.shots.map((s) => s.id))).toEqual([['a', 'b'], ['c'], ['d']]);
    expect(days.map((d) => d.near)).toEqual(['Today', 'Yesterday', null]);
  });

  it('gives a compact date for the days that are not near, and a year only for another year', () => {
    const [thisYear, lastYear] = byLocalDay(
      [shotAt('a', new Date(2026, 11, 15, 8, 0)), shotAt('b', new Date(2025, 10, 3, 8, 0))],
      now,
    );
    expect(thisYear?.short).not.toMatch(/2026/);
    expect(lastYear?.short).toMatch(/2025/);
  });
});
