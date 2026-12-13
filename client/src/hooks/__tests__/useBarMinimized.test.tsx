import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FOLD_AFTER_PX, useBarMinimized } from '../useBarMinimized';

function Bar() {
  const [minimized, expand] = useBarMinimized();
  return (
    <button data-testid="bar" data-minimized={minimized} onClick={expand}>
      Bar
    </button>
  );
}
const bar = () => screen.getByTestId('bar');
const scrollTo = (y: number) =>
  act(() => {
    window.scrollY = y;
    fireEvent.scroll(window);
  });

describe('useBarMinimized', () => {
  beforeEach(() => {
    window.scrollY = 0;
    // A page 2000px tall, so the bottom end sits well past every scroll used here.
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      value: 2000 + window.innerHeight,
    });
  });
  afterEach(() => {
    window.scrollY = 0;
  });

  it('folds once the page has moved down past the threshold, not before', () => {
    render(<Bar />);
    scrollTo(FOLD_AFTER_PX);
    expect(bar()).toHaveAttribute('data-minimized', 'false');
    scrollTo(FOLD_AFTER_PX + 1);
    expect(bar()).toHaveAttribute('data-minimized', 'true');
  });

  it('opens on any scroll back up, and at the top', () => {
    render(<Bar />);
    scrollTo(400);
    scrollTo(399);
    expect(bar()).toHaveAttribute('data-minimized', 'false');
    scrollTo(800);
    expect(bar()).toHaveAttribute('data-minimized', 'true');
    scrollTo(0);
    expect(bar()).toHaveAttribute('data-minimized', 'false');
  });

  it('stays folded through a rubber-band bounce at the bottom', () => {
    render(<Bar />);
    scrollTo(2000);
    expect(bar()).toHaveAttribute('data-minimized', 'true');
    scrollTo(2040);
    scrollTo(2000);
    expect(bar()).toHaveAttribute('data-minimized', 'true');
  });

  it('stays folded when Safari’s toolbar resizes the window and shifts the scroll', () => {
    render(<Bar />);
    scrollTo(400);
    const height = window.innerHeight;
    act(() => {
      window.innerHeight = height + 50;
      window.scrollY = 380;
      fireEvent.scroll(window);
    });
    window.innerHeight = height;
    expect(bar()).toHaveAttribute('data-minimized', 'true');
  });

  it('opens when asked, as a tap on the bar does', () => {
    render(<Bar />);
    scrollTo(400);
    fireEvent.click(bar());
    expect(bar()).toHaveAttribute('data-minimized', 'false');
  });
});
