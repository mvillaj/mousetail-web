import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useHeight } from '../useHeight';

function Measured() {
  const [ref, height] = useHeight();
  return (
    <div ref={ref} data-testid="box" data-height={height ?? 'unknown'}>
      content
    </div>
  );
}

/** A ResizeObserver whose callback the test fires, standing in for layout. */
function fakeResizeObserver() {
  const live = new Set<{ fire: () => void }>();
  const disconnect = vi.fn();
  class FakeRO {
    private entry: { fire: () => void };
    constructor(cb: () => void) {
      this.entry = { fire: cb };
    }
    observe() {
      live.add(this.entry);
    }
    disconnect() {
      live.delete(this.entry);
      disconnect();
    }
  }
  vi.stubGlobal('ResizeObserver', FakeRO);
  return { resize: () => live.forEach((e) => e.fire()), disconnect };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useHeight', () => {
  it('stays unknown where ResizeObserver is missing', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    render(<Measured />);
    expect(screen.getByTestId('box')).toHaveAttribute('data-height', 'unknown');
  });

  it('reports the element height each time it resizes, and lets go on unmount', () => {
    const ro = fakeResizeObserver();
    const { unmount } = render(<Measured />);
    const box = screen.getByTestId('box');
    let h = 120;
    Object.defineProperty(box, 'offsetHeight', { get: () => h, configurable: true });

    act(() => ro.resize());
    expect(box).toHaveAttribute('data-height', '120');

    h = 300;
    act(() => ro.resize());
    expect(box).toHaveAttribute('data-height', '300');

    unmount();
    expect(ro.disconnect).toHaveBeenCalled();
  });
});
