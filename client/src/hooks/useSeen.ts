import { useEffect, useState, type RefObject } from 'react';

// False until half of the element is on screen, then true for good. With `watch` false it stays false.
export function useSeen(target: RefObject<Element | null>, watch = true): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!watch) return;
    const el = target.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [target, watch]);
  return seen;
}
