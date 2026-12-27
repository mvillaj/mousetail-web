import { useCallback, useState } from 'react';

// Whether a page's title has scrolled up under its sticky strip. Put the returned ref on the title.
export function useTitleGone() {
  const [gone, setGone] = useState(false);
  const title = useCallback((el: HTMLElement | null) => {
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setGone(!e.isIntersecting), {
      rootMargin: '-64px 0px 0px 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [title, gone] as const;
}
