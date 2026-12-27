import { useSyncExternalStore } from 'react';

// The phone layout. Keep with $mobile-max in styles/app/_breakpoints.scss.
export const PHONE_LAYOUT = '(max-width: 860px)';

// Whether a media query matches, kept current. False where there is no matchMedia (jsdom).
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener('change', notify);
      return () => list?.removeEventListener('change', notify);
    },
    () => window.matchMedia?.(query).matches ?? false,
  );
}
