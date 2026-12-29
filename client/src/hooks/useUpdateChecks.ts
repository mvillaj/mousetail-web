import { useEffect } from 'react';
import { noticeUpdate, updateReady } from '../lib/appUpdate';

const HOUR = 60 * 60 * 1000;

// Browsers look for a new worker on a page load, which an app left open for days never has.
export function useUpdateChecks() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let checkedAt = Date.now();
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const registration = await navigator.serviceWorker.getRegistration();
        // Told once when a worker waits, the menus miss it if the server couldn't be asked just then.
        if (registration?.waiting && !updateReady()) await noticeUpdate();
        if (Date.now() - checkedAt < HOUR) return;
        await registration?.update();
        checkedAt = Date.now();
      } catch {
        // Offline, or the server is restarting: the next return tries again.
      }
    };
    const onReturn = () => void check();
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('online', onReturn);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('online', onReturn);
    };
  }, []);
}
