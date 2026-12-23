import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  delete document.documentElement.dataset.motion;
  vi.doUnmock('../motionFeatures');
  vi.resetModules();
  vi.restoreAllMocks();
});

describe('loadMotionFeatures', () => {
  it('hands LazyMotion the engine and marks the page ready', async () => {
    const { loadMotionFeatures, motionReady } = await import('../motion');
    expect(motionReady()).toBe(false);
    const engine = await loadMotionFeatures();
    expect(engine).toBeTruthy();
    expect(motionReady()).toBe(true);
    expect(document.documentElement.dataset.motion).toBe('ready');
  });

  it('leaves the fallbacks in place, and says so, when the engine fails to load', async () => {
    vi.doMock('../motionFeatures', () => {
      throw new Error('chunk failed');
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { loadMotionFeatures, motionReady } = await import('../motion');
    const settled = vi.fn();
    void loadMotionFeatures().then(settled, settled);
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(motionReady()).toBe(false);
    // LazyMotion keeps waiting rather than getting an error.
    expect(settled).not.toHaveBeenCalled();
  });
});

describe('motion tokens', () => {
  it('match the stylesheet’s', async () => {
    const { EASE_OUT, MOTION } = await import('../motion');
    const css = readFileSync(join(import.meta.dirname, '../../styles/app/_tokens.scss'), 'utf8');
    const token = (name: string) => new RegExp(`--${name}: (.+);`).exec(css)?.[1];
    expect(token('ease-out')).toBe(`cubic-bezier(${EASE_OUT.join(', ')})`);
    for (const [name, seconds] of Object.entries(MOTION)) {
      expect(token(`motion-${name}`), name).toBe(`${Math.round(seconds * 1000)}ms`);
    }
  });
});
