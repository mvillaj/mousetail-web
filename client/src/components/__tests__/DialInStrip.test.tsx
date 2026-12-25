import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Shot } from '@brewlab/shared';
import DialInStrip from '../DialInStrip';

const shot = (id: string, over: Partial<Shot> = {}): Shot => ({
  id,
  userId: 'usr_1',
  coffeeId: 'cof_a',
  grinderId: null,
  machineId: null,
  profileId: null,
  brewedAt: '2026-12-01T08:00:00Z',
  grindSetting: 10,
  grindMicrons: null,
  doseG: 18,
  yieldG: 36,
  shotTimeS: 28,
  preInfusionS: null,
  brewTempC: null,
  peakPressureBar: null,
  basket: null,
  wdt: false,
  rating: null,
  tasteBalance: 0,
  flavourNotes: [],
  notes: null,
  milkDrink: null,
  latteArt: null,
  photoUrl: null,
  createdAt: '2026-12-01T08:00:00Z',
  ...over,
});

describe('DialInStrip', () => {
  it('labels only the shots where something changed', () => {
    const { container } = render(
      <DialInStrip
        shots={[
          shot('a'),
          shot('b'),
          shot('c', { grindSetting: 9 }),
          shot('d', { grindSetting: 9 }),
          shot('e', { grindSetting: 9, yieldG: 38 }),
        ]}
      />,
    );
    const deltas = [...container.querySelectorAll('.dialin-delta')].map((d) => d.textContent);
    expect(deltas).toEqual(['', '', '−1 step', '', '+2 g']);
  });

  it('keeps the decimals of a small grind change, without float dust', () => {
    const { container } = render(
      <DialInStrip
        shots={[
          shot('a', { grindSetting: 1.25 }),
          shot('b', { grindSetting: 1.35 }),
          shot('c', { grindSetting: 1.31 }),
        ]}
      />,
    );
    const deltas = [...container.querySelectorAll('.dialin-delta')].map((d) => d.textContent);
    expect(deltas).toEqual(['', '+0.1 steps', '−0.04 steps']);
  });

  it('does not compare settings from two different grinders', () => {
    const { container } = render(
      <DialInStrip
        shots={[
          shot('a', { grinderId: 'grd_1', grindSetting: 114 }),
          shot('b', { grinderId: 'grd_2', grindSetting: 1 }),
          shot('c', { grinderId: 'grd_2', grindSetting: 2 }),
        ]}
      />,
    );
    const deltas = [...container.querySelectorAll('.dialin-delta')].map((d) => d.textContent);
    expect(deltas).toEqual(['', '', '+1 step']);
  });

  it('leaves out the change row when every shot repeats the recipe', () => {
    const { container } = render(<DialInStrip shots={[shot('a'), shot('b'), shot('c')]} />);
    expect(container.querySelector('.dialin-delta')).toBeNull();
  });

  it('marks only the newest shot as the latest', () => {
    const { container } = render(<DialInStrip shots={[shot('a'), shot('b'), shot('c')]} />);
    const latest = [...container.querySelectorAll('.dialin-shot')].map((col) =>
      col.classList.contains('latest'),
    );
    expect(latest).toEqual([false, false, true]);
  });

  it('marks the shots a phone hides, and quiets the change row when only they changed', () => {
    const shots = [
      shot('a'),
      shot('b', { grindSetting: 9 }),
      ...['c', 'd', 'e', 'f', 'g', 'h'].map((id) => shot(id, { grindSetting: 9 })),
    ];
    const { container } = render(<DialInStrip shots={shots} />);
    const older = [...container.querySelectorAll('.dialin-shot')].map((col) =>
      col.classList.contains('older'),
    );
    expect(older).toEqual([true, true, false, false, false, false, false, false]);
    expect(container.querySelector('.dialin-strip')).toHaveClass('phone-quiet');
  });

  it("marks time against each shot's recipe, as the coach reads it", () => {
    const turbo = { profileRatio: 3, profileDurationS: 17 };
    const { container } = render(
      <DialInStrip
        shots={[shot('a', { ...turbo, shotTimeS: 17 }), shot('b', { ...turbo, shotTimeS: 26 })]}
      />,
    );
    const green = [...container.querySelectorAll('.dialin-time')].map((t) =>
      t.classList.contains('on-target'),
    );
    expect(green).toEqual([true, false]);
    expect(screen.getByText('Green time is on target (17 ± 3 s)')).toBeTruthy();
  });

  it('reads a recipe from shots older than the strip shows', () => {
    const good = (id: string, day: string) =>
      shot(id, { brewedAt: `2026-11-${day}T08:00:00Z`, shotTimeS: 34, rating: 5 });
    const shown = shot('now', { shotTimeS: 34 });
    const { container } = render(
      <DialInStrip shots={[shown]} history={[shown, good('a', '01'), good('b', '02')]} />,
    );
    expect(container.querySelector('.dialin-time')).toHaveClass('on-target');
    expect(screen.getByText('Green time is on target (34 ± 6 s)')).toBeTruthy();
  });

  it('falls back to the roast window, and names no window when shots differ', () => {
    const { container, rerender } = render(<DialInStrip shots={[shot('a', { shotTimeS: 33 })]} />);
    expect(container.querySelector('.dialin-time')).toHaveClass('on-target');
    expect(screen.getByText('Green time is on target (28 ± 5 s)')).toBeTruthy();

    rerender(
      <DialInStrip shots={[shot('a'), shot('b', { profileRatio: 1.5, profileDurationS: 27 })]} />,
    );
    expect(screen.getByText('Green time is on target for its recipe')).toBeTruthy();
  });

  it('keeps the change row on a phone when a visible shot changed', () => {
    const shots = [
      ...['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => shot(id)),
      shot('h', { yieldG: 38 }),
    ];
    const { container } = render(<DialInStrip shots={shots} />);
    expect(container.querySelector('.dialin-strip')).not.toHaveClass('phone-quiet');
  });
});
