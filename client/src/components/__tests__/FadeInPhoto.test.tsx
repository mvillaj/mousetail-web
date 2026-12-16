import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import FadeInPhoto from '../FadeInPhoto';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// The browser's record of the photo's request, as a cache hit or a download leaves it.
function requestRecord({ transferSize }: { transferSize: number }) {
  class ResourceTiming {
    startTime = 1000;
    encodedBodySize = 40_000;
    transferSize = transferSize;
  }
  vi.stubGlobal('PerformanceResourceTiming', ResourceTiming);
  vi.spyOn(performance, 'getEntriesByName').mockReturnValue([
    new ResourceTiming() as unknown as PerformanceEntry,
  ]);
}

// The clock as the photo reads it: when it went into the page, then when it loaded.
function loadAfter(ms: number) {
  const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
  render(<FadeInPhoto src="/api/photos/p1" alt="Bag" />);
  const photo = screen.getByRole('img', { name: 'Bag' });
  now.mockReturnValue(1000 + ms);
  fireEvent.load(photo);
  return photo;
}

describe('FadeInPhoto', () => {
  it('holds a photo back until it has loaded', () => {
    render(<FadeInPhoto src="/api/photos/p1" alt="Bag" />);
    expect(screen.getByRole('img', { name: 'Bag' })).toHaveAttribute('data-pending');
  });

  it('fades in a photo that took a while to arrive', () => {
    const photo = loadAfter(400);
    expect(photo).not.toHaveAttribute('data-pending');
    expect(photo).not.toHaveAttribute('data-instant');
  });

  // On a reload a cached photo still loads a moment after it goes in; a fade there reads as a pop-in.
  it('shows a photo from the cache at once', () => {
    const photo = loadAfter(20);
    expect(photo).not.toHaveAttribute('data-pending');
    expect(photo).toHaveAttribute('data-instant');
  });

  // The record outranks the time it took: a slow decode from the cache still shows at once...
  it('shows a photo at once when its request came from the cache, however long it took', () => {
    requestRecord({ transferSize: 0 });
    expect(loadAfter(400)).toHaveAttribute('data-instant');
  });

  // ...and a quick download on a fast connection still fades in.
  it('fades in a photo that was downloaded, however quickly', () => {
    requestRecord({ transferSize: 40_300 });
    expect(loadAfter(20)).not.toHaveAttribute('data-instant');
  });
});
