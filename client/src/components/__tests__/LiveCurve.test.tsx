import { act, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearScaleShot,
  connectScale,
  disconnectScale,
  scaleShotLogged,
  scaleState,
} from '../../lib/scale';
import { fakeScale } from '../../test/fakeScale';
import LiveCurve from '../LiveCurve';

// One for all the tests: the app remembers the scale it connected to.
const scale = fakeScale();
let now = 0;
let grams = 0;

const pour = (seconds: number, gPerS: number) =>
  act(() => {
    for (let i = 0; i < seconds * 10; i++) {
      now += 100;
      grams += gPerS / 10;
      scale.send(Math.round(grams * 10) / 10);
    }
  });
const weight = () => screen.queryByRole('img', { name: /^Weight/ });
const flow = () => screen.queryByRole('img', { name: /^Flow/ });

beforeEach(async () => {
  // On from the last test: a pour is known by when it began.
  now += 60_000;
  grams = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  render(<LiveCurve />);
  await act(connectScale);
});
afterEach(() => {
  act(() => {
    disconnectScale();
    clearScaleShot();
  });
  vi.restoreAllMocks();
});
afterAll(() => scale.remove());

describe('LiveCurve', () => {
  it('draws the pour as it lands, then the whole of it', () => {
    pour(2, 0);
    expect(weight()).not.toBeInTheDocument();
    pour(10, 1.8);
    expect(screen.getByRole('group', { name: 'Pouring now' })).toBeInTheDocument();
    expect(weight()).toHaveAccessibleName('Weight: 18 g');
    expect(flow()).toHaveAccessibleName(/^Flow: 1\.[789] g\/s$/);
    pour(10, 2.2);
    expect(weight()).toHaveAccessibleName('Weight: 40 g');
    pour(3, 0);
    expect(screen.getByRole('group', { name: 'The pour' })).toBeInTheDocument();
    expect(weight()).toHaveAccessibleName('Weight: 40 g');
    expect(flow()).toHaveAccessibleName(/^Flow: peak 2\.[23] g\/s$/);
  });

  it('leaves once the shot is logged, late drips and all', () => {
    pour(2, 0);
    pour(20, 1.8);
    pour(3, 0);
    const { shot } = scaleState();
    if (!shot) throw new Error('No shot was found');
    act(() => scaleShotLogged(shot));
    expect(weight()).not.toBeInTheDocument();
    pour(1, 0.8);
    expect(weight()).not.toBeInTheDocument();
  });

  it('keeps a finished pour when the scale is lost, but not one cut short', async () => {
    pour(2, 0);
    pour(10, 1.8);
    act(() => scale.drop());
    expect(weight()).not.toBeInTheDocument();

    grams = 0;
    await act(connectScale);
    pour(2, 0);
    pour(20, 1.8);
    pour(3, 0);
    act(() => scale.drop());
    expect(weight()).toHaveAccessibleName('Weight: 36 g');
  });

  it('shows nothing for a few drips', () => {
    pour(2, 0);
    pour(2, 0.5);
    expect(weight()).not.toBeInTheDocument();
  });
});
