import { useRef, useState, type ImgHTMLAttributes } from 'react';

// A photo that arrives inside this came from the cache: it shows at once, with the card around it.
const CACHED_WITHIN_MS = 100;
// How long before the photo went into the page its request may have started.
const REQUEST_SLACK_MS = 50;

// Whether `src`, asked for at `askedAt`, came from the cache. The browser's record of this request
// says so when it has one: nothing transferred, though there was a body. A cache hit in memory leaves
// no record, and Safari before 16.4 has no sizes, so then the time it took decides.
function fromCache(src: string, askedAt: number): boolean {
  const entries =
    typeof performance.getEntriesByName === 'function'
      ? performance.getEntriesByName(new URL(src, window.location.href).href, 'resource')
      : [];
  const entry = entries.at(-1);
  if (
    typeof PerformanceResourceTiming === 'function' &&
    entry instanceof PerformanceResourceTiming &&
    entry.startTime >= askedAt - REQUEST_SLACK_MS &&
    entry.encodedBodySize > 0
  ) {
    return entry.transferSize === 0;
  }
  return performance.now() - askedAt < CACHED_WITHIN_MS;
}

// A photo held back until it has loaded, so it fades in over its frame instead of popping.
export default function FadeInPhoto({
  src,
  className,
  ...img
}: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'onLoad' | 'onError'> & { src: string }) {
  // Keyed by src, so a replaced photo fades in again rather than popping.
  const [settled, setSettled] = useState<{ src: string; instant: boolean } | null>(null);
  // When this src went into the page, to tell a cached photo from one still downloading.
  const asked = useRef<{ src: string; at: number } | null>(null);
  // An error settles it too, so a broken photo shows rather than leaving a blank frame.
  const settle = () => {
    const at = asked.current?.src === src ? asked.current.at : -Infinity;
    setSettled({ src, instant: fromCache(src, at) });
  };
  const shown = settled?.src === src ? settled : null;
  return (
    <img
      {...img}
      className={className ? `fade-in-photo ${className}` : 'fade-in-photo'}
      src={src}
      data-pending={shown ? undefined : ''}
      // Lands in the same commit as data-pending goes, so the opacity changes with no transition.
      data-instant={shown?.instant ? '' : undefined}
      onLoad={settle}
      onError={settle}
      // A photo already in memory shows at once: the fade is only for one still arriving.
      // The attribute goes now, not on the re-render: by then a layout animation around it has
      // read the styles, and the fade would play anyway.
      ref={(el) => {
        if (el && asked.current?.src !== src) asked.current = { src, at: performance.now() };
        if (!el?.complete || el.naturalWidth === 0) return;
        el.removeAttribute('data-pending');
        // A new object on every commit would draw again, and run this again, for good.
        setSettled((prev) => (prev?.src === src ? prev : { src, instant: true }));
      }}
    />
  );
}
