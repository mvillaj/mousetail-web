import { useEffect } from 'react';

const HOUR = 60 * 60 * 1000;

// Browsers look for a new worker on a page load, which an app left open for days never has.
export function useUpdateChecks() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let checkedAt = Date.now();
    const check = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - checkedAt < HOUR) return;
      try {
        const registration = await navigator.serviceWorker.getRegistration();
        await registration?.update();
        checkedAt = Date.now();
      } catch {
        // Offline, or the server is restarting: the next return tries again.
      }
    };
    const onVisibilityChange = () => void check();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);
}
