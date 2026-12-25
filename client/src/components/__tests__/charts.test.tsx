import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STOCK_PROFILES } from '@brewlab/shared';
import { ProfileCurve } from '../charts';

const PROFILE = { ...STOCK_PROFILES[0], id: 'prf_1' };

// Captures the observer so a test can scroll the chart into view.
function stubObserver() {
  let notify: IntersectionObserverCallback = () => {};
  const disconnect = vi.fn();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: IntersectionObserverCallback) {
        notify = cb;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const scroll = (isIntersecting: boolean) =>
    act(() =>
      notify([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver),
    );
  return { scroll, disconnect };
}

const chart = () => screen.getByRole('img', { name: 'Pressure profile' });

afterEach(() => vi.unstubAllGlobals());

describe('ProfileCurve', () => {
  it('waits to be seen before drawing, then draws once', () => {
    const { scroll, disconnect } = stubObserver();
    render(<ProfileCurve profile={PROFILE} drawWhenSeen />);
    expect(chart()).toHaveAttribute('data-draw', 'waiting');
    scroll(false);
    expect(chart()).toHaveAttribute('data-draw', 'waiting');
    scroll(true);
    expect(chart()).toHaveAttribute('data-draw', 'seen');
    expect(disconnect).toHaveBeenCalled();
  });

  it('never holds the curve back where nothing can say it is on screen', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    render(<ProfileCurve profile={PROFILE} drawWhenSeen />);
    expect(chart()).toHaveAttribute('data-draw', 'seen');
  });

  it('does not wait unless asked, as on the cards of a list', () => {
    stubObserver();
    render(<ProfileCurve profile={PROFILE} />);
    expect(chart()).not.toHaveAttribute('data-draw');
  });
});
