import { useEffect, useState } from 'react';

/** Seconds since `active` became true, for honest "still going" feedback. */
export function useElapsed(active: boolean): number | null {
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    if (!active) {
      setSeconds(null);
      return;
    }
    setSeconds(0);
    const started = performance.now();
    const t = setInterval(() => setSeconds(Math.floor((performance.now() - started) / 1000)), 1000);
    return () => clearInterval(t);
  }, [active]);
  return seconds;
}
