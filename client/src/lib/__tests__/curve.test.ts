import { describe, expect, it } from 'vitest';
import { STOCK_PROFILES } from '@brewlab/shared';
import { pressureAt, pressureCorners, roundedPath, smoothPressurePaths } from '../curve';

const arc = STOCK_PROFILES.find((p) => p.name === 'Modern Arc')!;

/** Every number pair in an SVG path, as points. */
function pathPoints(d: string) {
  return [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => ({ x: +m[1], y: +m[2] }));
}

describe('pressureCorners', () => {
  const corners = pressureCorners(arc);
  const barAt = (t: number) => corners.find((c) => c.t === t)?.bar;

  it('starts from 0 bar and settles on each stage', () => {
    expect(corners[0]).toEqual({ t: 0, bar: 0 });
    expect(corners.some((c) => c.bar === 3)).toBe(true);
    expect(corners.some((c) => c.bar === 9)).toBe(true);
    expect(corners.at(-1)).toEqual({ t: 35, bar: 6 });
  });

  it('crosses each stage edge by a straight line either side of it', () => {
    // Modern Arc's pre-infusion ends at 10 s.
    expect(barAt(10 - 1.2)).toBe(3);
    expect(barAt(10 + 1.2)).toBe(9);
  });

  it('moves between stages faster under "Fast" transitions', () => {
    const fast = pressureCorners({ ...arc, transition: 'fast' });
    expect(fast.find((c) => c.t === 10 + 0.3)?.bar).toBe(9);
  });

  it('runs in time order', () => {
    for (const profile of STOCK_PROFILES) {
      const ts = pressureCorners(profile).map((c) => c.t);
      expect(ts).toEqual([...ts].sort((a, b) => a - b));
    }
  });

  it('copes with an empty profile', () => {
    expect(pressureCorners({ stages: [] })).toEqual([]);
    expect(
      smoothPressurePaths(
        { stages: [] },
        (t) => t,
        (b) => b,
      ).line,
    ).toMatch(/^M/);
  });
});

describe('pressureAt', () => {
  const at = pressureAt(arc);

  it('reads the curve at any second', () => {
    expect(at(0)).toBe(0);
    expect(at(5)).toBe(3);
    expect(at(10)).toBeCloseTo(6);
    expect(at(20)).toBe(9);
    expect(at(35)).toBe(6);
    expect(at(99)).toBe(6);
  });

  it('copes with an empty profile', () => {
    expect(pressureAt({ stages: [] })(3)).toBe(0);
  });
});

describe('roundedPath', () => {
  it('rounds an inner corner with a curve and leaves the ends where they are', () => {
    const d = roundedPath(
      [
        { x: 0, y: 100 },
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      10,
    );
    expect(d).toBe('M0.00,100.00 L0.00,10.00 Q0.00,0.00 10.00,0.00 L100.00,0.00');
  });

  it('takes no more than half of a short line', () => {
    const d = roundedPath(
      [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 100 },
      ],
      10,
    );
    expect(d).toContain('L2.00,0.00 Q4.00,0.00 4.00,2.00');
  });
});

describe('smoothPressurePaths', () => {
  it('never overshoots the profile', () => {
    // y is bar itself here, so every point must sit within 0 and the peak.
    for (const profile of STOCK_PROFILES) {
      const max = Math.max(...profile.stages.flatMap((s) => [s.pressureBar, s.endPressureBar]));
      for (const p of pathPoints(
        smoothPressurePaths(
          profile,
          (t) => t * 20,
          (b) => b,
          2,
        ).line,
      )) {
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(max + 1e-9);
      }
    }
  });
});
