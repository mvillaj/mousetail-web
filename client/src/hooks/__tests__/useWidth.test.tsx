import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useWidth } from '../useWidth';

function Measured() {
  const [ref, width] = useWidth();
  return <div ref={ref}>{width ?? 'unmeasured'}</div>;
}

// A ResizeObserver a test can fire, as a browser would after a resize.
function stubResizeObserver() {
  const callbacks: (() => void)[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        callbacks.push(cb);
      }
      observe() {}
      disconnect() {}
    },
  );
  return () => callbacks.forEach((cb) => cb());
}

const setOffsetWidth = (px: number) =>
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(px);

describe('useWidth', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('measures the element and follows it as it resizes', () => {
    const resize = stubResizeObserver();
    setOffsetWidth(480);
    render(<Measured />);
    expect(screen.getByText('480')).toBeInTheDocument();

    setOffsetWidth(320);
    act(resize);
    expect(screen.getByText('320')).toBeInTheDocument();
  });

  it('stays unmeasured without ResizeObserver', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    render(<Measured />);
    expect(screen.getByText('unmeasured')).toBeInTheDocument();
  });
});
