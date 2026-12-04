import { useEffect, useState } from 'react';

const KEY = 'brewlab.sidebar';

// The slide's length and the drop's fall after it, and then some: see `slide` below.
export const SLIDE_OVER_MS = 900;

// As last left on this device; open by default so new users see labels.
export function sidebarStartsOpen(): boolean {
  try {
    const left = localStorage.getItem(KEY);
    if (left) return left === 'open';
  } catch {
    // Private mode: nothing is remembered.
  }
  return true;
}

interface Slide {
  // How far through itself it starts: 0, unless it turns another one back.
  from: number;
  // Whether it runs on the reverse of the usual curve, to meet that one.
  turned: boolean;
}

// How far through its slide the sidebar is (0 to 1), or null when it's still.
export function slideProgress(sidebar: HTMLElement | null): number | null {
  const slide = sidebar
    ?.getAnimations?.()
    .find((a) => /^rail-(open|close)$/.test((a as CSSAnimation).animationName));
  return slide?.effect?.getComputedTiming().progress ?? null;
}

// `slide` is set only during a toggle, so the stylesheet animates nothing else.
export function useSidebar() {
  const [open, setOpen] = useState(sidebarStartsOpen);
  const [slide, setSlide] = useState<Slide | null>(null);

  // A clock, not animationend: under reduced motion there's nothing to end.
  useEffect(() => {
    if (!slide) return;
    const over = setTimeout(() => setSlide(null), SLIDE_OVER_MS);
    return () => clearTimeout(over);
  }, [slide]);

  // `progress` is how far through a slide it already is (slideProgress).
  function toggle(progress: number | null) {
    const next = !open;
    setOpen(next);
    // Mid-slide, it reverses from where it is, on the curve run backwards.
    setSlide((was) =>
      progress === null ? { from: 0, turned: false } : { from: 1 - progress, turned: !was?.turned },
    );
    try {
      localStorage.setItem(KEY, next ? 'open' : 'rail');
    } catch {
      // Private mode: the choice lasts until the app closes.
    }
  }

  return { open, slide, toggle };
}
