import { useLayoutEffect, useState } from 'react';

// An element's width, kept current, through a callback ref so it follows an element that mounts late.
// Measured before paint, so a layout chosen from it never flashes. Undefined without ResizeObserver (jsdom).
export function useWidth<T extends HTMLElement = HTMLDivElement>() {
  const [el, setEl] = useState<T | null>(null);
  const [width, setWidth] = useState<number>();
  useLayoutEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    setWidth(el.offsetWidth);
    const ro = new ResizeObserver(() => setWidth(el.offsetWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width] as const;
}
