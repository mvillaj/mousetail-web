import { useState } from 'react';
import type { RoastLevel } from '@brewlab/shared';

// Decorative (alt="") since the coffee's name is always beside it.
// `eager` is for photos in the first screenful: fetched at once and ahead of the rest.
export default function CoffeePhoto({
  src,
  roaster,
  roastLevel,
  eager = false,
}: {
  src: string | null;
  roaster: string;
  roastLevel: RoastLevel | null;
  eager?: boolean;
}) {
  // Keyed by src, so a replaced photo fades in again rather than popping.
  const [settledSrc, setSettledSrc] = useState<string | null>(null);
  if (src) {
    // An error settles it too, so a broken photo shows rather than leaving a blank frame.
    const settle = () => setSettledSrc(src);
    return (
      <img
        className="coffee-photo"
        src={src}
        alt=""
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : 'auto'}
        decoding="async"
        data-pending={settledSrc === src ? undefined : ''}
        onLoad={settle}
        onError={settle}
        // A photo already in the cache shows at once: the fade is only for one still arriving.
        // The attribute goes now, not on the re-render: by then the card's layout animation has
        // read the styles, and the fade would play anyway.
        ref={(img) => {
          if (!img?.complete || img.naturalWidth === 0) return;
          img.removeAttribute('data-pending');
          settle();
        }}
      />
    );
  }
  return (
    <div className="coffee-photo coffee-photo-empty" data-roast={roastLevel ?? 'unknown'}>
      <span aria-hidden="true">{roaster.trim().charAt(0).toUpperCase() || '·'}</span>
    </div>
  );
}
