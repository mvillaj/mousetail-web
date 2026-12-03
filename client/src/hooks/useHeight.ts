import { useEffect, useRef, useState } from 'react';

/**
 * A ref to put on an element, and that element's height, kept current as it
 * resizes. Undefined until it's known, and for good where ResizeObserver
 * isn't (jsdom): callers fall back to letting the element size itself.
 */
export function useHeight<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null);
  const [height, setHeight] = useState<number>();
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, height] as const;
}
