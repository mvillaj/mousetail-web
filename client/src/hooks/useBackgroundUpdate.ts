import { useEffect, useEffectEvent, useRef } from 'react';
import { hasUnsavedWork } from '../lib/unsaved';

// An update reloads every open tab, so each tab shares this lock while a reload would disturb it.
const IN_USE = 'mousetail:in-use';

const inUse = () => document.visibilityState === 'visible' || hasUnsavedWork();

function claimInUse(): () => Promise<void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const released = navigator.locks.request(IN_USE, { mode: 'shared' }, () => held);
  return async () => {
    release();
    await released;
  };
}

// Applies a waiting update once every tab is hidden with nothing unsaved. Without Web Locks it never does.
export function useBackgroundUpdate(ready: boolean, update: () => Promise<void>) {
  const releaseClaim = useRef<(() => Promise<void>) | null>(null);

  const check = useEffectEvent(async () => {
    if (!('locks' in navigator)) return;
    if (inUse()) {
      releaseClaim.current ??= claimInUse();
      return;
    }
    const release = releaseClaim.current;
    releaseClaim.current = null;
    await release?.();
    if (!ready) return;
    // Exclusive, so it is granted only when no tab holds a claim.
    await navigator.locks.request(IN_USE, { ifAvailable: true }, async (lock) => {
      // The person may have come back during the wait.
      if (lock && !inUse()) await update();
    });
  });

  useEffect(() => {
    void check();
  }, [ready]);

  useEffect(() => {
    const onVisibilityChange = () => void check();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void releaseClaim.current?.();
      releaseClaim.current = null;
    };
  }, []);
}
