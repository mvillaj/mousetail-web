import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { usePageScrollLock } from '../usePageScrollLock';

const root = () => document.documentElement.style;

// jsdom lays nothing out, so each test says how tall the page is.
function pageHeight(scrollHeight: number) {
  Object.defineProperty(document.documentElement, 'scrollHeight', {
    configurable: true,
    value: scrollHeight,
  });
  Object.defineProperty(document.documentElement, 'clientHeight', {
    configurable: true,
    value: 800,
  });
}

afterEach(() => {
  delete (document.documentElement as { scrollHeight?: number }).scrollHeight;
  delete (document.documentElement as { clientHeight?: number }).clientHeight;
});

describe('usePageScrollLock', () => {
  it('holds a scrolling page still, keeping its scrollbar gutter', () => {
    pageHeight(2000);
    const lock = renderHook(() => usePageScrollLock());
    expect(root().overflow).toBe('hidden');
    expect(root().scrollbarGutter).toBe('stable');
    lock.unmount();
    expect(root().overflow).toBe('');
    expect(root().scrollbarGutter).toBe('');
  });

  it('adds no gutter to a page that had no scrollbar', () => {
    pageHeight(600);
    const lock = renderHook(() => usePageScrollLock());
    expect(root().overflow).toBe('hidden');
    expect(root().scrollbarGutter).toBe('');
    lock.unmount();
  });

  it('stays locked until the last of several overlays closes, in any order', () => {
    pageHeight(2000);
    const first = renderHook(() => usePageScrollLock());
    const second = renderHook(() => usePageScrollLock());
    first.unmount();
    expect(root().overflow).toBe('hidden');
    second.unmount();
    expect(root().overflow).toBe('');
  });
});
