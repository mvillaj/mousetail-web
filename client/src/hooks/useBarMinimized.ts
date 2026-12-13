import { useEffect, useState } from 'react';

// How far the page must move down before the bar folds, so a stray nudge doesn't fold it.
export const FOLD_AFTER_PX = 6;

// The phone tab bar folds to icons while the document scrolls down, and opens on the way back up or at the top (after animate-ui's bottom navigation).
export function useBarMinimized() {
  const [minimized, setMinimized] = useState(false);

  useEffect(() => {
    let last = window.scrollY;
    let lastHeight = window.innerHeight;
    let down = 0;
    const onScroll = () => {
      const y = window.scrollY;
      const height = window.innerHeight;
      const moved = y - last;
      const from = last;
      const resized = height !== lastHeight;
      last = y;
      lastHeight = height;
      if (y <= 0) {
        down = 0;
        setMinimized(false);
        return;
      }
      // Safari's toolbar growing or collapsing moves the scroll without anyone scrolling.
      if (resized) return;
      if (moved > 0) {
        down += moved;
        if (down > FOLD_AFTER_PX) setMinimized(true);
      } else if (moved < 0) {
        // iOS overscrolls past the bottom; settling back from there is not scrolling up.
        if (from > document.documentElement.scrollHeight - height) return;
        down = 0;
        setMinimized(false);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return [minimized, () => setMinimized(false)] as const;
}
