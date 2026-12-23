import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEEP_SCROLL, useScrollToTop } from '../useScrollToTop';

const TOP = { top: 0, left: 0, behavior: 'instant' };
const scrollTo = vi.fn();

// jsdom lays nothing out, so each test says where the page is and how tall the window is.
function settle({ height = 800, scrollY = 0 } = {}) {
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(height);
  vi.spyOn(window, 'scrollY', 'get').mockReturnValue(scrollY);
}

function renderAt(path: string) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={['/elsewhere', path]} initialIndex={1}>
      {children}
    </MemoryRouter>
  );
  return renderHook(
    () => {
      const { pathname } = useLocation();
      useScrollToTop(pathname);
      return useNavigate();
    },
    { wrapper },
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
  vi.stubGlobal('scrollTo', scrollTo);
  settle();
});

afterEach(() => {
  vi.useRealTimers();
  scrollTo.mockClear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useScrollToTop', () => {
  it('starts a pushed page at the top', () => {
    const { result } = renderAt('/a');
    act(() => result.current('/b'));
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(TOP);
  });

  it('leaves back and forward to the browser', () => {
    const { result } = renderAt('/a');
    act(() => result.current(-1));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  // iOS Safari grows its collapsed toolbar after the reset and scrolls to hold the content still.
  it('resets again each time the toolbar changes the height', () => {
    const { result } = renderAt('/a');
    act(() => result.current('/b'));
    settle({ height: 780, scrollY: 20 });
    window.dispatchEvent(new Event('resize'));
    settle({ height: 760, scrollY: 20 });
    window.dispatchEvent(new Event('resize'));
    expect(scrollTo).toHaveBeenCalledTimes(3);
  });

  it('ignores a resize that leaves the height alone', () => {
    const { result } = renderAt('/a');
    act(() => result.current('/b'));
    window.dispatchEvent(new Event('resize'));
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  // VoiceOver, find in page or a #link scroll without a touch.
  it('leaves the page to a scroll that came without a toolbar change', () => {
    const { result } = renderAt('/a');
    act(() => result.current('/b'));
    settle({ scrollY: 300 });
    window.dispatchEvent(new Event('scroll'));
    vi.advanceTimersToNextFrame();
    settle({ height: 740, scrollY: 300 });
    window.dispatchEvent(new Event('resize'));
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  // Safari may send its compensating scroll before the new height shows.
  it('keeps watching when the height changes in the frame after a scroll', () => {
    const { result } = renderAt('/a');
    act(() => result.current('/b'));
    settle({ scrollY: 20 });
    window.dispatchEvent(new Event('scroll'));
    settle({ height: 780, scrollY: 20 });
    vi.advanceTimersToNextFrame();
    expect(scrollTo).toHaveBeenCalledTimes(2);
    settle({ height: 760, scrollY: 20 });
    window.dispatchEvent(new Event('resize'));
    expect(scrollTo).toHaveBeenCalledTimes(3);
  });

  it('leaves a replace that keeps the page alone', () => {
    const { result } = renderAt('/a');
    act(() => result.current('/b'));
    act(() => result.current('/b', { replace: true, state: { cleared: true } }));
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('keeps watching the toolbar through a replace that keeps the page', () => {
    const { result } = renderAt('/a');
    act(() => result.current('/b'));
    act(() => result.current('/b', { replace: true, state: { cleared: true } }));
    settle({ height: 780, scrollY: 20 });
    window.dispatchEvent(new Event('resize'));
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it('starts the open page at the top when it is pushed again after going back', () => {
    const { result } = renderAt('/a');
    act(() => result.current(-1));
    act(() => result.current('/elsewhere'));
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(TOP);
  });

  it('starts a replaced page at the top', () => {
    const { result } = renderAt('/a');
    act(() => result.current('/b', { replace: true }));
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(TOP);
  });

  it('leaves the scroll alone when a replace only changes the page’s address', () => {
    const { result } = renderAt('/a');
    act(() => result.current('/b', { replace: true, state: KEEP_SCROLL }));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it.each(['touchstart', 'pointerdown', 'wheel', 'keydown'])(
    'leaves a resize after a %s to the user',
    (type) => {
      const { result } = renderAt('/a');
      act(() => result.current('/b'));
      window.dispatchEvent(new Event(type));
      settle({ height: 780 });
      window.dispatchEvent(new Event('resize'));
      expect(scrollTo).toHaveBeenCalledTimes(1);
    },
  );

  it('stops watching when the page goes', () => {
    const { result, unmount } = renderAt('/a');
    act(() => result.current('/b'));
    unmount();
    settle({ height: 780 });
    window.dispatchEvent(new Event('resize'));
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });
});
