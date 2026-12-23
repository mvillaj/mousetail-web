import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LOADING_DELAY_MS,
  usePlaceholderDelay,
  usePlaceholderShown,
} from '../../hooks/useDelayPassed';
import { Skeleton } from '../ui';
import { Placeholder } from '../Skeletons';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const Stage = ({ name }: { name: string }) => (
  <Placeholder key={name} label={`Loading ${name}`}>
    <p>{name}</p>
  </Placeholder>
);

describe('Placeholder', () => {
  it('shows nothing while a quick load is in flight', () => {
    render(<Stage name="shell" />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('shows its placeholders once the load runs long', () => {
    render(<Stage name="shell" />);
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByRole('status')).toHaveTextContent('Loading shell');
  });

  // The shell's placeholder hands over to the page's: a fresh delay would blank the screen between them.
  it('takes over at once from a placeholder already on screen', () => {
    const { rerender } = render(<Stage name="shell" />);
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    rerender(<Stage name="page" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading page');
  });

  it('waits again once the last placeholder has gone', () => {
    const { rerender } = render(<Stage name="shell" />);
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    rerender(<p>Loaded</p>);
    rerender(<Stage name="page" />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});

// The launch screen stays up while a page is loading, and not for a part of one.
describe('placeholders the launch screen waits for', () => {
  it('marks a page placeholder, before and after the delay', () => {
    render(<Stage name="page" />);
    expect(screen.getByRole('status')).toHaveAttribute('data-page-loading');
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByRole('status')).toHaveAttribute('data-page-loading');
  });

  it('leaves a part of a page unmarked', () => {
    render(
      <>
        <Placeholder label="Loading the coach" wholePage={false}>
          <p>coach</p>
        </Placeholder>
        <Skeleton label="Loading shots" secondary />
      </>,
    );
    for (const status of screen.getAllByRole('status')) {
      expect(status).not.toHaveAttribute('data-page-loading');
    }
  });

  it('marks a page skeleton', () => {
    render(<Skeleton label="Loading profiles" />);
    expect(screen.getByRole('status')).toHaveAttribute('data-page-loading');
  });
});

describe('Placeholder waiting on another', () => {
  // Sign-in can finish before the shell's placeholder shows; the page's MUST NOT start the wait again.
  it('finishes the wait of a placeholder it takes over from', () => {
    const { rerender } = render(<Stage name="shell" />);
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS - 50));
    rerender(<Stage name="page" />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(50));
    expect(screen.getByRole('status')).toHaveTextContent('Loading page');
  });
});

describe('Placeholder hand-over limits', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  // A page being left with its placeholders up MUST NOT make the next page's skip the delay.
  it("doesn't take over from another page's placeholder", () => {
    window.history.replaceState(null, '', '/coffees');
    const { rerender } = render(<Stage name="shell" />);
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    window.history.replaceState(null, '', '/shots');
    rerender(<Stage name="page" />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  // A list inside a drawn page gets its own delay, so a load that ends a moment later never flashes.
  it('keeps the delay for a secondary list', () => {
    const { rerender } = render(<Stage name="shell" />);
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    rerender(<Skeleton label="Loading shots" secondary />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByRole('status')).toHaveTextContent('Loading shots');
  });

  it('draws at once when immediate', () => {
    render(
      <Placeholder label="Loading page" immediate>
        <p>page</p>
      </Placeholder>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Loading page');
  });

  // The loading screen's bare ground waits like a placeholder but draws none.
  it("doesn't take over from a wait that drew nothing", () => {
    function Ground() {
      usePlaceholderShown({ drawn: false });
      return null;
    }
    const { rerender } = render(<Ground />);
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    rerender(<Stage name="page" />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  // A component that keeps the delay for good, as the home page does, MUST NOT hold the wait open.
  it('starts a fresh wait once an earlier one is over', () => {
    function Holder() {
      usePlaceholderDelay();
      return null;
    }
    const { rerender } = render(<Holder />);
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS * 4));
    rerender(
      <>
        <Holder />
        <Stage name="page" />
      </>,
    );
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});
