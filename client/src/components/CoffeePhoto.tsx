import type { RoastLevel } from '@brewlab/shared';
import FadeInPhoto from './FadeInPhoto';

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
  if (src) {
    return (
      <FadeInPhoto
        className="coffee-photo"
        src={src}
        alt=""
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : 'auto'}
        decoding="async"
      />
    );
  }
  return (
    <div className="coffee-photo coffee-photo-empty" data-roast={roastLevel ?? 'unknown'}>
      <span aria-hidden="true">{roaster.trim().charAt(0).toUpperCase() || '·'}</span>
    </div>
  );
}
