import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOVER_INTENT_MS, usePrefetchOnIntent } from '../usePrefetchOnIntent';

function Target({ load }: { load: () => void }) {
  const prefetchOnIntent = usePrefetchOnIntent();
  return <button {...prefetchOnIntent(load)}>Open</button>;
}

const target = () => screen.getByRole('button', { name: 'Open' });

describe('usePrefetchOnIntent', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('loads once a pointer has rested on the target', () => {
    const load = vi.fn();
    render(<Target load={load} />);
    fireEvent.pointerEnter(target(), { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(HOVER_INTENT_MS - 1));
    expect(load).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(load).toHaveBeenCalledOnce();
  });

  it('loads nothing for a pointer that only passes over it', () => {
    const load = vi.fn();
    render(<Target load={load} />);
    fireEvent.pointerEnter(target(), { pointerType: 'mouse' });
    fireEvent.pointerLeave(target(), { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(HOVER_INTENT_MS));
    expect(load).not.toHaveBeenCalled();
  });

  it('waits for the press on touch, which has no hover', () => {
    const load = vi.fn();
    render(<Target load={load} />);
    fireEvent.pointerEnter(target(), { pointerType: 'touch' });
    act(() => vi.advanceTimersByTime(HOVER_INTENT_MS));
    expect(load).not.toHaveBeenCalled();
    fireEvent.pointerDown(target(), { pointerType: 'touch' });
    expect(load).toHaveBeenCalledOnce();
  });

  it('loads at once on focus', () => {
    const load = vi.fn();
    render(<Target load={load} />);
    fireEvent.focus(target());
    expect(load).toHaveBeenCalledOnce();
  });

  it('loads nothing once the target is gone', () => {
    const load = vi.fn();
    const { unmount } = render(<Target load={load} />);
    fireEvent.pointerEnter(target(), { pointerType: 'mouse' });
    unmount();
    act(() => vi.advanceTimersByTime(HOVER_INTENT_MS));
    expect(load).not.toHaveBeenCalled();
  });
});
