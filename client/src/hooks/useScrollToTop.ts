import { useEffectEvent, useLayoutEffect, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

// Once the user acts, a moved toolbar is theirs.
const INTERACTIONS = ['touchstart', 'pointerdown', 'wheel', 'keydown'] as const;

// Router state for a REPLACE that only changes the address of the page being read.
export const KEEP_SCROLL = { keepScroll: true } as const;

const keepsScroll = (state: unknown) =>
  typeof state === 'object' && state !== null && 'keepScroll' in state;

const toTop = () => window.scrollTo?.({ top: 0, left: 0, behavior: 'instant' });

// A new page starts at the top; back and forward are left to the browser.
// iOS Safari grows a collapsed toolbar after the reset and scrolls by the difference to hold the content still,
// so while the toolbar keeps changing the window's height, reset again. A scroll without a height change is someone else's, and ends the watch.
// Safari may send that scroll before the height changes, so a scroll is judged a frame later.
export function useScrollToTop(page: unknown) {
  const navigationType = useNavigationType();
  const { key, state } = useLocation();
  // Every PUSH is a new page, even to the page already open. A REPLACE that keeps the page, such as
  // clearing location state, is not, and MUST NOT restart the effect: that would end the watch.
  const [pushKey, setPushKey] = useState(key);
  if (navigationType === 'PUSH' && key !== pushKey) setPushKey(key);
  const staysPut = useEffectEvent(
    () => navigationType === 'POP' || (navigationType === 'REPLACE' && keepsScroll(state)),
  );
  useLayoutEffect(() => {
    if (staysPut()) return;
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
  }, [page, pushKey]);
}
