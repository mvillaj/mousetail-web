import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { useScrollEdges } from '../hooks/useScrollEdges';
import { useScrolling } from '../hooks/useScrolling';
import BrandLockup from '../components/BrandLockup';
import BrandRing from '../components/BrandRing';
import type { WhatsNewEntry, navFor } from './navLinks';
import Nav from './Nav';

// The rail shows the ring; open, its drop runs along as the word is written. All in the stylesheet.
export function SidebarBrand() {
  return (
    <Link to="/" className="brand brand-link">
      <BrandRing />
      <BrandLockup />
    </Link>
  );
}

// How far in from an edge the sidebar's nav fades; .nav-frame in styles/app/shell/_sidebar.scss.
const NAV_FADE = 52;

// Scrolls on a short window, with edge fades and a pointer-only chevron; the scrollbar shows only while scrolling.
export function SidebarNav({
  groups,
  rail,
  whatsNew,
  onInstall,
}: {
  groups: ReturnType<typeof navFor>;
  rail: boolean;
  whatsNew?: WhatsNewEntry;
  onInstall?: () => void;
}) {
  const nav = useRef<HTMLElement>(null);
  const { above, below } = useScrollEdges(nav);
  const placedAt = useRef<number | null>(null);
  const scrolling = useScrolling(nav, placedAt);
  const { pathname } = useLocation();
  const [gutter, setGutter] = useState<number | null>(null);
  const [settled, setSettled] = useState(false);

  // The fades and scrollbar ease only once the nav has found its first position. Two frames: the
  // first scroll event of the initial placement lands in the first one. Until then a reload would
  // paint the last row, then fade it out.
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setSettled(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);

  // The scrollbar's reserved width: 4px where the custom one is drawn, 0 where it overlays (Safari).
  useLayoutEffect(() => {
    const el = nav.current;
    if (!el) return;
    // Hidden on a narrow window, so measured again once it shows.
    const read = () => {
      if (el.offsetWidth) setGutter(el.offsetWidth - el.clientWidth);
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const sized = new ResizeObserver(read);
    sized.observe(el);
    return () => sized.disconnect();
  }, []);
  const gutterStyle: (CSSProperties & Record<'--nav-gutter', string>) | undefined =
    gutter == null ? undefined : { '--nav-gutter': `${gutter}px` };

  // Scroll only the nav's own area: scrollIntoView would scroll the page too.
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    let height = el.clientHeight;
    const place = () => {
      const active = el.querySelector<HTMLElement>('a.active');
      if (!active) return;
      // Measured on screen, clear of the fade at either edge (NAV_FADE).
      const view = el.getBoundingClientRect();
      const row = active.getBoundingClientRect();
      const was = el.scrollTop;
      if (row.top < view.top + NAV_FADE) el.scrollTop -= view.top + NAV_FADE - row.top;
      else if (row.bottom > view.bottom - NAV_FADE) {
        el.scrollTop += row.bottom - view.bottom + NAV_FADE;
      }
      if (el.scrollTop !== was) placedAt.current = el.scrollTop;
    };
    place();

    // A shorter window keeps it too, unless it had been scrolled out of view.
    if (typeof ResizeObserver === 'undefined') return;
    const sized = new ResizeObserver(() => {
      const before = height;
      height = el.clientHeight;
      const active = el.querySelector('a.active');
      if (!active || !height || (before && height >= before)) return;
      const top = active.getBoundingClientRect().top - el.getBoundingClientRect().top;
      // From nothing: the window was too narrow for a sidebar, and now isn't.
      if (!before || (top >= 0 && top < before)) place();
    });
    sized.observe(el);
    return () => sized.disconnect();
  }, [pathname]);

  return (
    <div
      className="nav-frame"
      data-more-above={above || undefined}
      data-more-below={below || undefined}
      data-scrolling={scrolling || undefined}
      data-settled={settled || undefined}
      style={gutterStyle}
    >
      <Nav groups={groups} rail={rail} whatsNew={whatsNew} onInstall={onInstall} ref={nav} />
      <button
        type="button"
        className="nav-more"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => {
          const el = nav.current;
          if (!el) return;
          const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          el.scrollBy({ top: el.clientHeight * 0.7, behavior: calm ? 'auto' : 'smooth' });
        }}
      >
        <ChevronDown aria-hidden="true" />
      </button>
    </div>
  );
}
