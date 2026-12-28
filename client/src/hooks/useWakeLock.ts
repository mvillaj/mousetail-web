import { useEffect } from 'react';

// Keeps the screen on while `active`. Without it a tablet sleeps mid-shot, which can drop the scale.
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;

    const hold = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (done) void next.release();
        else lock = next;
      } catch {
        // Refused, as on a low battery. The screen then sleeps as usual.
      }
    };
    void hold();
    // The browser drops the lock whenever the page is hidden.
    document.addEventListener('visibilitychange', hold);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', hold);
      void lock?.release();
    };
  }, [active]);
}
