import { useEffectEvent, useLayoutEffect } from 'react';
import { useNavigationType } from 'react-router-dom';

// Once the user acts, a moved toolbar is theirs.
const INTERACTIONS = ['touchstart', 'pointerdown', 'wheel', 'keydown'] as const;

const toTop = () => window.scrollTo?.({ top: 0, left: 0, behavior: 'instant' });

// A new page starts at the top; back and forward are left to the browser.
// iOS Safari grows a collapsed toolbar after the reset and scrolls by the difference to hold the content still,
// so while the toolbar keeps changing the window's height, reset again. A scroll without a height change is someone else's, and ends the watch.
// Safari may send that scroll before the height changes, so a scroll is judged a frame later.
export function useScrollToTop(page: unknown) {
  const navigationType = useNavigationType();
  // A REPLACE that keeps the page, such as clearing location state, is not a new page.
  const isPop = useEffectEvent(() => navigationType === 'POP');
  useLayoutEffect(() => {
    if (isPop()) return;
    toTop();
    let height = window.innerHeight;
    let frame = 0;
    const watch = new AbortController();
    const done = () => {
      cancelAnimationFrame(frame);
      watch.abort();
    };
    const resized = () => {
      if (window.innerHeight === height) return;
      height = window.innerHeight;
      toTop();
    };
    const scrolled = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (window.innerHeight !== height) resized();
        else if (window.scrollY !== 0) done();
      });
    };
    const listen = { signal: watch.signal, capture: true, passive: true };
    window.addEventListener('resize', resized, listen);
    window.addEventListener('scroll', scrolled, listen);
    for (const type of INTERACTIONS) window.addEventListener(type, done, listen);
    return done;
  }, [page]);
}
