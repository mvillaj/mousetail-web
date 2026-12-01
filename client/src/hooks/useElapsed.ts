import { useEffect, useState } from 'react';

/** Seconds since `active` became true, for honest "still going" feedback. */
export function useElapsed(active: boolean): number | null {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!active) return;
    const started = performance.now();
    const t = setInterval(() => setSeconds(Math.floor((performance.now() - started) / 1000)), 1000);
    return () => {
      clearInterval(t);
      // Ready at zero for the next run.
      setSeconds(0);
    };
  }, [active]);
  return active ? seconds : null;
}
