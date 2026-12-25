import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdUnsaved } from '../../lib/unsaved';
import { useBackgroundUpdate } from '../useBackgroundUpdate';

// jsdom has no Web Locks. Enough of them for this hook: shared claims, and an exclusive one granted only if free.
function fakeLocks() {
  let held = 0;
  return {
    async request(
      _name: string,
      options: { mode?: string; ifAvailable?: boolean },
      callback: (lock: object | null) => Promise<void>,
    ) {
      if (options.ifAvailable && held > 0) return callback(null);
      held += 1;
      try {
        await callback({});
      } finally {
        held -= 1;
      }
    },
  };
}

function setLocks(value: unknown) {
  Object.defineProperty(navigator, 'locks', { configurable: true, value });
}

async function setVisibility(value: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    // Lets the claim's release and the exclusive request settle.
    await new Promise((resolve) => setTimeout(resolve));
  });
}

const update = vi.fn(async () => {});
const start = (ready: boolean) =>
  renderHook((props: { ready: boolean }) => useBackgroundUpdate(props.ready, update), {
    initialProps: { ready },
  });

describe('useBackgroundUpdate', () => {
  beforeEach(() => {
    update.mockClear();
    setLocks(fakeLocks());
  });
  afterEach(async () => {
    await setVisibility('visible');
    Reflect.deleteProperty(document, 'visibilityState');
    Reflect.deleteProperty(navigator, 'locks');
  });

  it('waits until the app is hidden', async () => {
    start(true);
    await setVisibility('visible');
    expect(update).not.toHaveBeenCalled();
    await setVisibility('hidden');
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('applies an update that becomes ready while already hidden', async () => {
    const { rerender } = start(false);
    await setVisibility('hidden');
    expect(update).not.toHaveBeenCalled();
    await act(async () => {
      rerender({ ready: true });
      await new Promise((resolve) => setTimeout(resolve));
    });
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('waits while something is unsaved, then applies the next time it is hidden', async () => {
    const release = holdUnsaved();
    start(true);
    await setVisibility('hidden');
    expect(update).not.toHaveBeenCalled();
    release();
    await setVisibility('visible');
    await setVisibility('hidden');
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('waits while another tab is in use', async () => {
    let closeOtherTab = () => {};
    void navigator.locks.request(
      'mousetail:in-use',
      { mode: 'shared' },
      () => new Promise<void>((resolve) => (closeOtherTab = resolve)),
    );
    start(true);
    await setVisibility('hidden');
    expect(update).not.toHaveBeenCalled();
    closeOtherTab();
    await setVisibility('visible');
    await setVisibility('hidden');
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('leaves the update to the banner without Web Locks', async () => {
    Reflect.deleteProperty(navigator, 'locks');
    start(true);
    await setVisibility('hidden');
    expect(update).not.toHaveBeenCalled();
  });
});
