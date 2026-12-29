import { describe, expect, it } from 'vitest';
import { createShotDetector, type ScaleShot } from '../shotDetector';
import recorded from './fixtures/recordedShots.json';

// A scale's readings, 10 a second, built up one event at a time.
class Bench {
  t = 0;
  g = 0;
  shots: ScaleShot[] = [];
  detector = createShotDetector();

  read(g = this.g) {
    this.g = g;
    const shot = this.detector.add(this.t, Math.round(g * 10) / 10);
    if (shot) this.shots.push(shot);
    this.t += 100;
    return this;
  }
  wait(seconds: number) {
    for (let i = 0; i < seconds * 10; i++) this.read();
    return this;
  }
  pour(seconds: number, gPerS: number) {
    for (let i = 0; i < seconds * 10; i++) this.read(this.g + gPerS / 10);
    return this;
  }
}

describe('shot detector', () => {
  it.each([
    { shot: 0, yieldG: 36, pourS: 19.3 },
    { shot: 1, yieldG: 35.4, pourS: 21.7 },
  ])('finds recorded shot $shot, once', ({ shot, yieldG, pourS }) => {
    const { t, g } = recorded[shot];
    const detector = createShotDetector();
    const found = t.map((at, i) => detector.add(at, g[i])).filter((s) => s != null);
    expect(found).toHaveLength(1);
    expect(found[0].yieldG).toBe(yieldG);
    // Read off the recording's flow by eye, so only to about half a second.
    expect(Math.abs(found[0].pourS - pourS)).toBeLessThan(0.6);
  });

  it('keeps the pour as evenly spaced weights, from the first drips to the last', () => {
    const [shot] = new Bench().wait(2).pour(20, 1.8).wait(3).shots;
    expect(shot.weightsG[0]).toBe(0);
    expect(shot.weightsG[4]).toBe(1.8);
    expect(shot.weightsG[40]).toBe(18);
    expect(shot.weightsG.at(-1)).toBe(36);
    // 20 s of pour, and the time it took to be sure it was over.
    expect(shot.weightsG.length).toBeGreaterThan(84);
    expect(shot.weightsG.length).toBeLessThan(92);
  });

  it('draws a nudge as the pour it interrupted, and counts from an untared cup', () => {
    const bench = new Bench().wait(1).read(80).wait(4).pour(11, 1.8).read(103).read(99.9);
    const [shot] = bench.pour(9, 1.8).wait(3).shots;
    const steps = shot.weightsG.slice(1).map((g, i) => g - shot.weightsG[i]);
    expect(shot.weightsG[0]).toBe(0);
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...steps)).toBeLessThan(1);
  });

  it('knows when coffee is landing', () => {
    const bench = new Bench().wait(2);
    expect(bench.detector.pouring).toBe(false);
    bench.pour(5, 1.5);
    expect(bench.detector.pouring).toBe(true);
    bench.pour(15, 1.8).wait(3);
    expect(bench.detector.pouring).toBe(false);
  });

  it('gives the pour so far, as the finished shot will have it', () => {
    const bench = new Bench().wait(2);
    expect(bench.detector.pourSoFar()).toBeNull();
    const soFar = bench.pour(10, 1.8).detector.pourSoFar();
    expect(soFar?.weightsG.at(-1)).toBe(18);
    const [shot] = bench.pour(10, 1.8).wait(3).shots;
    expect(shot.startedAt).toBe(soFar?.startedAt);
    expect(shot.weightsG.slice(0, 40)).toEqual(soFar?.weightsG.slice(0, 40));
    expect(bench.detector.pourSoFar()).toBeNull();
  });

  it('weighs only the coffee when the cup was never tared', () => {
    const { shots } = new Bench().wait(1).read(81.4).wait(3).pour(20, 1.8).wait(3);
    expect(shots.map((s) => s.yieldG)).toEqual([36]);
  });

  it('ignores a cup put down, tared and lifted', () => {
    const bench = new Bench().wait(1).read(3).read(60).read(81.4).wait(4);
    bench.read(0).wait(12).read(-81.4).wait(12);
    expect(bench.shots).toEqual([]);
  });

  it('ignores beans and rinse water', () => {
    const beans = new Bench().wait(1).pour(4, 4.5).wait(20);
    const rinse = new Bench().wait(1).pour(20, 0.3).wait(20);
    expect([...beans.shots, ...rinse.shots]).toEqual([]);
  });

  it('still finds the shot after the beans were weighed', () => {
    const bench = new Bench().wait(1).pour(4, 4.5).wait(3).read(0).wait(3);
    bench.pour(20, 1.8).wait(3);
    expect(bench.shots.map((s) => s.yieldG)).toEqual([36]);
  });

  it('keeps the weight from before a cup is lifted early', () => {
    const snatched = new Bench().wait(1).pour(20, 1.8).read(-81.4).wait(3);
    const pressed = new Bench().wait(1).pour(20, 1.8).wait(0.5).read(55).read(-81.4).wait(3);
    const slowly = new Bench().wait(1).pour(20, 1.8).read(35.2).read(34.4).read(33.5).read(20);
    slowly.wait(3);
    for (const { shots } of [snatched, pressed, slowly]) {
      expect(shots.map((s) => s.yieldG)).toEqual([36]);
    }
  });

  it('starts from the first drips when they come slowly', () => {
    const { shots } = new Bench().wait(5).pour(6, 0.2).pour(18, 1.9).wait(3);
    expect(shots).toHaveLength(1);
    expect(shots[0].yieldG).toBe(35.4);
    expect(shots[0].pourS).toBeGreaterThan(22.5);
  });

  it('times a pour that tapers off to the stop, not to where it slowed', () => {
    const bench = new Bench().wait(1).pour(10, 2.4);
    for (let flow = 2.4; flow > 1; flow -= 0.1) bench.pour(1, flow);
    const [shot] = bench.wait(3).shots;
    expect(Math.abs(shot.pourS - 24)).toBeLessThan(1.2);
  });

  it('corrects the shot when a paused pour picks up again', () => {
    const { shots } = new Bench().wait(1).pour(10, 1.5).wait(4).pour(12, 1.75).wait(3);
    expect(shots.at(-1)?.yieldG).toBe(36);
  });

  it('keeps weighing through a nudged or briefly lifted cup', () => {
    const nudged = new Bench().wait(1).pour(11, 1.8).read(23).read(19.9).pour(9, 1.8).wait(3);
    const lifted = new Bench().wait(1).pour(11, 1.8).read(-60).wait(1).read(20.2).pour(9, 1.8);
    lifted.wait(3);
    expect(nudged.shots.map((s) => s.yieldG)).toEqual([36.1]);
    expect(lifted.shots.map((s) => s.yieldG)).toEqual([36.4]);
  });

  it('counts the drips that land before a long soak', () => {
    const bench = new Bench().wait(1).pour(3, 1).wait(20);
    expect(bench.shots).toEqual([]);
    expect(bench.detector.pouring).toBe(false);
    const [shot] = bench.pour(20, 1.65).wait(3).shots;
    expect(shot.yieldG).toBe(36);
    // The curve starts at the first reading past the 3 g that soaked.
    expect(shot.weightsG[0]).toBeGreaterThanOrEqual(3);
    expect(shot.weightsG[0]).toBeLessThan(3.5);
    // From when it picked up: the soak isn't pour.
    expect(Math.abs(shot.pourS - 20)).toBeLessThan(1);
  });

  it('counts both halves of a shot that pauses, as the same pour', () => {
    const { shots } = new Bench().wait(1).pour(9, 1.4).wait(13).pour(13, 1.8).wait(3);
    expect(shots.map((s) => s.yieldG)).toEqual([12.6, 36]);
    expect(shots[0].startedAt).toBe(shots[1].startedAt);
  });

  it('finds one shot after another, with the first cup left on', () => {
    const bench = new Bench().wait(1).pour(20, 1.8).wait(30).read(0).wait(3);
    bench.pour(20, 1.9).wait(3);
    expect(bench.shots.map((s) => s.yieldG)).toEqual([36, 38]);
  });
});
