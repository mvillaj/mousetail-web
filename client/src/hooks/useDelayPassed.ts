import { useEffect, useState } from 'react';

// Most loads finish inside this, so they never flash a loading state.
export const LOADING_DELAY_MS = 250;

// False until `ms` after the component mounts, then true for good.
export function useDelayPassed(ms = LOADING_DELAY_MS): boolean {
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setPassed(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return passed;
}
