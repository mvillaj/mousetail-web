import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { coffeesViewAtStart, useCoffeesView } from '../useCoffeesView';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('useCoffeesView', () => {
  it('starts on cards with nothing remembered', () => {
    const { result } = renderHook(() => useCoffeesView());
    expect(result.current[0]).toBe('cards');
  });

  it('is found as it was left', () => {
    const { result, unmount } = renderHook(() => useCoffeesView());
    act(() => result.current[1]('list'));
    expect(result.current[0]).toBe('list');
    unmount();

    expect(coffeesViewAtStart()).toBe('list');
    expect(renderHook(() => useCoffeesView()).result.current[0]).toBe('list');
  });

  it('starts on cards when what was stored is not a view', () => {
    localStorage.setItem('brewlab.coffeesView', 'table');
    expect(coffeesViewAtStart()).toBe('cards');
  });

  it('still switches when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const { result } = renderHook(() => useCoffeesView());
    expect(result.current[0]).toBe('cards');
    act(() => result.current[1]('list'));
    expect(result.current[0]).toBe('list');
  });
});
