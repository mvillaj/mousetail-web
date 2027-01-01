import { describe, expect, it } from 'vitest';
import type { ShotCurve } from '@brewlab/shared';
import { createShotDetector } from '../shotDetector';
import { flowOf, scaleTraces } from '../scaleCurve';
import recorded from './fixtures/recordedShots.json';

const stage = { flowLimitMlS: 4, id: 's', kind: 'infusion' as const };
const plan: ShotCurve['plan'] = {
  stages: [
    { ...stage, id: 'pre', kind: 'preinfusion', durationS: 8, pressureBar: 3, endPressureBar: 3 },
    { ...stage, durationS: 32, pressureBar: 9, endPressureBar: 6 },
  ],
};
// 20 s at 2 g/s, then two seconds still.
const weightsG = Array.from({ length: 89 }, (_, i) => Math.min(40, i / 2));
const curve: ShotCurve = { stepS: 0.25, pourS: 20, weightsG, plan };

describe('flow from weight', () => {
  it('reads a steady pour as its rate, ends included, and a still cup as none', () => {
    const flow = flowOf(weightsG, 0.25);
    expect(flow).toHaveLength(weightsG.length);
    expect(flow[0]).toBeCloseTo(2);
    expect(flow[40]).toBeCloseTo(2);
    expect(flow.at(-1)).toBe(0);
  });

  it('is never negative, nor made of nothing', () => {
    expect(flowOf([10, 9.9, 9.8], 0.25).every((v) => v === 0)).toBe(true);
    expect(flowOf([5], 0.25)).toEqual([0]);
    expect(flowOf([], 0.25)).toEqual([]);
  });

  // What the scale itself showed at its fastest: 2.81 and 2.55 g/s.
  it.each([
    { shot: 0, peak: 2.6 },
    { shot: 1, peak: 2.4 },
  ])('peaks near $peak g/s in recorded shot $shot', ({ shot, peak }) => {
    const { t, g } = recorded[shot];
    const detector = createShotDetector();
    const found = t.map((at, i) => detector.add(at, g[i])).find((s) => s != null);
    const flow = flowOf(found?.weightsG ?? [], 0.25);
    expect(Math.abs(Math.max(...flow) - peak)).toBeLessThan(0.15);
  });
});

describe('scale traces', () => {
  it("puts the pour at the end of the shot's time, over the pressure up to the stop", () => {
    const traces = scaleTraces(curve, 28);
    expect(traces).toMatchObject({ pourStart: 'estimated', pourFromS: 8 });
    expect(traces.weight[0]).toEqual({ t: 8, v: 0 });
    expect(traces.flow[0].t).toBe(8);
    // The profile runs 40 s, but the machine was stopped at 28.
    expect(traces.pressure[0]).toEqual({ t: 0, v: 0 });
    expect(traces.pressure.at(-1)?.t).toBe(28);
    // The last drips land after the stop.
    expect(traces).toMatchObject({ spanS: 30, planSpanS: 30 });
  });

  it('moves the pour when the time is corrected', () => {
    expect(scaleTraces(curve, 31).pourFromS).toBe(11);
  });

  it.each([
    { shorterBy: -1.1, pourStart: 'estimated' },
    { shorterBy: -1, pourStart: 'too-close' },
    { shorterBy: -0.4, pourStart: 'too-close' },
    { shorterBy: 0, pourStart: 'too-close' },
    { shorterBy: 0.5, pourStart: 'too-close' },
    { shorterBy: 1, pourStart: 'too-close' },
    { shorterBy: 1.1, pourStart: 'not-aligned' },
  ])('with a time $shorterBy s shorter than the pour is $pourStart, and never before zero', (c) => {
    const traces = scaleTraces(curve, 20 - c.shorterBy);
    expect(traces.pourStart).toBe(c.pourStart);
    expect(traces.pourFromS).toBeCloseTo(c.pourStart === 'estimated' ? -c.shorterBy : 0);
    const times = [...traces.weight, ...traces.flow, ...traces.pressure].map((p) => p.t);
    expect(Math.min(...times)).toBeGreaterThanOrEqual(0);
  });

  it("keeps the scale's own spacing wherever the pour is placed", () => {
    for (const shotTimeS of [28, 20, 15]) {
      const { weight } = scaleTraces(curve, shotTimeS);
      expect(weight[40].t - weight[0].t).toBeCloseTo(10);
    }
  });

  it('draws the whole plan on its own clock when the time is shorter than the pour', () => {
    const traces = scaleTraces(curve, 15);
    expect(traces).toMatchObject({ pourStart: 'not-aligned', pourFromS: 0, spanS: 22 });
    expect(traces.pressure.at(-1)?.t).toBe(40);
    expect(traces.planSpanS).toBe(40);
  });

  it('has no pressure without a profile', () => {
    expect(scaleTraces({ ...curve, plan: null }, 28).pressure).toEqual([]);
  });
});
