import type { RoastLevel } from '@brewlab/shared';

// Decorative (alt="") since the coffee's name is always beside it.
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
      <img
        className="coffee-photo"
        src={src}
        alt=""
        loading={eager ? 'eager' : 'lazy'}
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
