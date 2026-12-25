import { describe, expect, it } from 'vitest';
import { STOCK_PROFILES, totalDurationS, type Es1Stage } from '@brewlab/shared';
import {
  curveBetween,
  pressureAt,
  pressureCorners,
  roundedPath,
  smoothPressurePaths,
  type CurveProfile,
} from '../curve';

const arc = STOCK_PROFILES.find((p) => p.name === 'Modern arc')!;

// Every number pair in an SVG path, as points.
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
    // Modern arc's pre-infusion ends at 10 s.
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

describe('curveBetween', () => {
  const stage = (id: string, durationS: number, bar: number, over: Partial<Es1Stage> = {}) => ({
    id,
    kind: 'infusion' as const,
    durationS,
    pressureBar: bar,
    endPressureBar: bar,
    flowLimitMlS: 4,
    ...over,
  });
  const pre = stage('pre', 8, 3, { kind: 'preinfusion' });
  const one = stage('one', 20, 9);
  const two = stage('two', 10, 6);
  const base: CurveProfile = { stages: [pre, one, two] };
  const line = (p: CurveProfile) =>
    smoothPressurePaths(
      p,
      (t) => t * 10,
      (bar) => bar * 10,
    ).line;
  const peak = (p: CurveProfile) => Math.max(...pressureCorners(p).map((c) => c.bar));

  const edits: [string, CurveProfile][] = [
    ['a pressure', { stages: [pre, { ...one, pressureBar: 7, endPressureBar: 7 }, two] }],
    ['a duration', { stages: [pre, { ...one, durationS: 40 }, two] }],
    ['the transition', { ...base, transition: 'fast' }],
    ['a step added', { stages: [pre, one, two, stage('three', 5, 4)] }],
    ['a step added between others', { stages: [pre, one, stage('mid', 5, 2), two] }],
    ['a step removed', { stages: [pre, two] }],
    ['pre-infusion removed', { stages: [one, two] }],
    ['steps swapped', { stages: [pre, two, one] }],
    ['every stage replaced', { stages: [stage('new', 30, 5)] }],
  ];

  // Both ways, so adding is also checked as removing.
  it.each(edits)('starts on the old curve and ends on the new one: %s', (_, edited) => {
    for (const [from, to] of [
      [base, edited],
      [edited, base],
    ]) {
      expect(line(curveBetween(from, to, 0))).toBe(line(from));
      expect(line(curveBetween(from, to, 1))).toBe(line(to));
      const half = totalDurationS(curveBetween(from, to, 0.5));
      expect(half).toBeCloseTo((totalDurationS(from) + totalDurationS(to)) / 2);
    }
  });

  it('takes ids that repeat, from a saved profile or a move made part-way through a removal', () => {
    const repeated: CurveProfile = { stages: [pre, one, { ...two, id: 'one' }] };
    const removed: CurveProfile = { stages: [pre, one] };
    expect(line(curveBetween(repeated, removed, 0))).toBe(line(repeated));
    expect(line(curveBetween(repeated, removed, 1))).toBe(line(removed));

    const three = stage('three', 12, 5);
    const removing = curveBetween(
      { stages: [pre, one, two, three] },
      { stages: [pre, one, three] },
      0.5,
    );
    const moved: CurveProfile = { stages: [pre, three, one] };
    const moving = curveBetween(removing, moved, 0.5);
    const ids = moving.stages.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(line(curveBetween(moving, moved, 0))).toBe(line(moving));
  });

  it('opens a new step out of the curve rather than as a spike at its full pressure', () => {
    const low: CurveProfile = { stages: [stage('one', 20, 3)] };
    const added: CurveProfile = { stages: [stage('one', 20, 3), stage('high', 10, 9)] };
    expect(peak(curveBetween(low, added, 0.05))).toBeLessThan(3.5);
    expect(peak(curveBetween(added, low, 0.95))).toBeLessThan(3.5);
  });
});
