import { useState, type ImgHTMLAttributes } from 'react';

// A photo held back until it has loaded, so it fades in over its frame instead of popping.
export default function FadeInPhoto({
  src,
  className,
  ...img
}: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'onLoad' | 'onError'> & { src: string }) {
  // Keyed by src, so a replaced photo fades in again rather than popping.
  const [settledSrc, setSettledSrc] = useState<string | null>(null);
  // An error settles it too, so a broken photo shows rather than leaving a blank frame.
  const settle = () => setSettledSrc(src);
  return (
    <img
      {...img}
      className={className ? `fade-in-photo ${className}` : 'fade-in-photo'}
      src={src}
      data-pending={settledSrc === src ? undefined : ''}
      onLoad={settle}
      onError={settle}
      // A photo already in the cache shows at once: the fade is only for one still arriving.
      // The attribute goes now, not on the re-render: by then a layout animation around it has
      // read the styles, and the fade would play anyway.
      ref={(el) => {
        if (!el?.complete || el.naturalWidth === 0) return;
        el.removeAttribute('data-pending');
        settle();
      }}
    />
  );
}
