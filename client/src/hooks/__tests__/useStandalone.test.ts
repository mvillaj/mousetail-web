import { afterEach, describe, expect, it, vi } from 'vitest';
import { isStandalone } from '../useStandalone';

const mediaMatching = (matches: boolean) => (query: string) => ({ matches, media: query });

describe('isStandalone', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is true when launched from the home screen', () => {
    vi.stubGlobal('matchMedia', mediaMatching(true));
    expect(isStandalone()).toBe(true);
  });

  it('is true on older iOS, which only sets navigator.standalone', () => {
    vi.stubGlobal('matchMedia', mediaMatching(false));
    vi.stubGlobal('navigator', { ...navigator, standalone: true });
    expect(isStandalone()).toBe(true);
  });

  it('is false in a browser tab', () => {
    vi.stubGlobal('matchMedia', mediaMatching(false));
    expect(isStandalone()).toBe(false);
  });
});
