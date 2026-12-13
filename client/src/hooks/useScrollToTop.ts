import { useLayoutEffect } from 'react';
import { useNavigationType } from 'react-router-dom';

// Once the user acts, a moved toolbar is theirs: their own scroll, or a turned phone.
const INTERACTIONS = ['touchstart', 'pointerdown', 'wheel', 'keydown'] as const;

const toTop = () => window.scrollTo?.({ top: 0, left: 0, behavior: 'instant' });

// A new page starts at the top; back and forward are left to the browser.
// iOS Safari grows a collapsed toolbar after the reset and scrolls by the difference to hold the content still,
// so while the toolbar keeps changing the window's height, reset again. A scroll without a height change is someone else's, and ends the watch.
export function useScrollToTop(page: unknown) {
  const navigationType = useNavigationType();
  useLayoutEffect(() => {
    if (navigationType === 'POP') return;
    toTop();
    let height = window.innerHeight;
    const watch = new AbortController();
    const done = () => watch.abort();
    const hold = () => {
      if (window.innerHeight !== height) {
        height = window.innerHeight;
        toTop();
      } else if (window.scrollY !== 0) {
        done();
      }
    };
    const listen = { signal: watch.signal, capture: true, passive: true };
    window.addEventListener('resize', hold, listen);
    window.addEventListener('scroll', hold, listen);
    for (const type of INTERACTIONS) window.addEventListener(type, done, listen);
    return done;
  }, [page, navigationType]);
}
