import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STOCK_PROFILES, type Es1Profile } from '@brewlab/shared';
import PhaseCurve from '../PhaseCurve';

const motion = vi.hoisted(() => ({ reduce: false }));
vi.mock('motion/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('motion/react')>()),
  useReducedMotion: () => motion.reduce,
}));

const BEFORE: Es1Profile = { ...STOCK_PROFILES[0], id: 'prf_1' };
const AFTER: Es1Profile = {
  ...BEFORE,
  stages: BEFORE.stages.map((s) => ({ ...s, pressureBar: 2, endPressureBar: 2 })),
};

const line = (root: HTMLElement) => root.querySelector('.chart-draw')?.getAttribute('d');
const drawnAs = (profile: Es1Profile) => {
  const { container, unmount } = render(<PhaseCurve profile={profile} />);
  const d = line(container);
  unmount();
  return d;
};
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  motion.reduce = false;
});

describe('PhaseCurve', () => {
  it('moves to an edit through the shapes between, and lands on it', () => {
    const [before, after] = [drawnAs(BEFORE), drawnAs(AFTER)];
    const { container, rerender } = render(<PhaseCurve profile={BEFORE} />);
    rerender(<PhaseCurve profile={AFTER} />);
    pass(100);
    expect(line(container)).not.toBe(before);
    expect(line(container)).not.toBe(after);
    pass(1000);
    expect(line(container)).toBe(after);
  });

  it('carries on from where it had got to when edited again on the way', () => {
    const before = drawnAs(BEFORE);
    const { container, rerender } = render(<PhaseCurve profile={BEFORE} />);
    rerender(<PhaseCurve profile={AFTER} />);
    pass(100);
    const partWay = line(container);
    rerender(<PhaseCurve profile={BEFORE} />);
    expect(line(container)).toBe(partWay);
    pass(1000);
    expect(line(container)).toBe(before);
  });

  it('stays still for an edit that is not to the curve', () => {
    const { container, rerender } = render(<PhaseCurve profile={BEFORE} />);
    const frames = vi.spyOn(globalThis, 'requestAnimationFrame');
    const before = line(container);
    rerender(<PhaseCurve profile={{ ...BEFORE, name: 'Renamed' }} />);
    expect(frames).not.toHaveBeenCalled();
    expect(line(container)).toBe(before);
    frames.mockRestore();
  });

  it('shows an edit at once under reduced motion', () => {
    motion.reduce = true;
    const after = drawnAs(AFTER);
    const { container, rerender } = render(<PhaseCurve profile={BEFORE} />);
    rerender(<PhaseCurve profile={AFTER} />);
    expect(line(container)).toBe(after);
  });
});
