import { useEffect } from 'react';

// Overlays can stack and close in any order, so the page unlocks only when the last one goes.
let locks = 0;

// Holds the page still while an overlay is open. A page that scrolled keeps its scrollbar's room, so nothing shifts sideways.
export function usePageScrollLock() {
  useEffect(() => {
    const root = document.documentElement;
    if (locks++ === 0) {
      if (root.scrollHeight > root.clientHeight) root.style.scrollbarGutter = 'stable';
      root.style.overflow = 'hidden';
    }
    return () => {
      if (--locks === 0) {
        root.style.overflow = '';
        root.style.scrollbarGutter = '';
      }
    };
  }, []);
}
