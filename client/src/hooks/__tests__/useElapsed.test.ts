import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useElapsed } from '../useElapsed';

beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] }));
afterEach(() => vi.useRealTimers());

describe('useElapsed', () => {
  it('is null while inactive', () => {
    const { result } = renderHook(() => useElapsed(false));
    expect(result.current).toBeNull();
  });

  it('counts whole seconds while active', () => {
    const { result } = renderHook(() => useElapsed(true));
    expect(result.current).toBe(0);
    act(() => vi.advanceTimersByTime(3000));
    expect(result.current).toBe(3);
  });

  it('goes back to null when it stops, and starts again from zero', () => {
    const { result, rerender } = renderHook(({ active }) => useElapsed(active), {
      initialProps: { active: true },
    });
    act(() => vi.advanceTimersByTime(2000));
    expect(result.current).toBe(2);

    rerender({ active: false });
    expect(result.current).toBeNull();

    rerender({ active: true });
    expect(result.current).toBe(0);
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current).toBe(1);
  });
});
