import { useId, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DIALED_IN_MIN_RATING, isDialedIn, type Coffee } from '@brewlab/shared';
import { daysOffRoast, shortDate } from '../lib/format';
import CoffeePhoto from './CoffeePhoto';
import { Coffee as SteamingCup } from './NavIcons';

/** Roaster · Origin, Region · Process · Roast: one line for what a bag is. */
export function coffeeMeta(c: Coffee): string {
  const place = [c.origin, c.region].filter(Boolean).join(', ');
  return [c.roaster, place, c.process, c.roastLevel ? `${c.roastLevel} roast` : null]
    .filter(Boolean)
    .join(' · ');
}

/**
 * "Dialed in", as a chip on the bag's photo: the twin of the Shared badge, with
 * the sidebar's steaming cup, whose steam rises while the card is hovered or
 * focused. Why it's dialed in shows on hover, keyboard focus, or a tap.
 *
 * It sits over the photo's link, so with a mouse a click opens the coffee as
 * the photo would. On a touch screen there's no hover, so a tap shows the why
 * instead; the coffee's name is still the link there.
 */
function DialedInChip({ to, count, steaming }: { to: string; count: number; steaming: boolean }) {
  const navigate = useNavigate();
  const tip = useId();
  const open = () => {
    if (window.matchMedia?.('(hover: hover)').matches) navigate(to);
  };
  return (
    <span className="dialed-chip" tabIndex={0} aria-describedby={tip} onClick={open}>
      <SteamingCup animate={steaming} className="dialed-chip-cup" />
      Dialed in
      <span className="dialed-chip-tip" role="tooltip" id={tip}>
        {count} shots rated {DIALED_IN_MIN_RATING} stars or more
      </span>
    </span>
  );
}

/**
 * A bag on a shelf: its photo, its name, one line of what it is, and how fresh
 * it is. Everything else (tasting notes, shots, ratings) is on its own page.
 *
 * `corner` sits over the photo's top right: the actions you reach for often
 * (pin, the more menu). `action` sits at the foot of the card (Explore's
 * Clone). A coffee that's dialed in says so on its photo. `byline` adds who
 * shared it, for coffees that aren't yours.
 */
export default function CoffeeCard({
  coffee,
  corner,
  action,
  byline = false,
}: {
  coffee: Coffee;
  corner?: React.ReactNode;
  action?: React.ReactNode;
  byline?: boolean;
}) {
  const off = coffee.finishedAt ? null : daysOffRoast(coffee.roastDate);
  const dialedIn = isDialedIn(coffee.wellRatedShotCount);
  const to = `/coffees/${coffee.id}`;
  // Only drives the chip's steam; the card's own hover styles are CSS. Always
  // tracked, so it can't be left on if the chip comes and goes mid-hover.
  const [steaming, setSteaming] = useState(false);
  return (
    <article
      className="coffee-card"
      onPointerEnter={() => setSteaming(true)}
      onPointerLeave={() => setSteaming(false)}
      onFocus={() => setSteaming(true)}
      onBlur={() => setSteaming(false)}
    >
      <div className="coffee-card-media">
        {/* The title below is the link people and screen readers use; this
            one is a bigger target for a pointer and skipped by everyone else. */}
        <Link to={to} tabIndex={-1} aria-hidden="true" className="coffee-card-photo">
          <CoffeePhoto
            src={coffee.photoUrl}
            roaster={coffee.roaster}
            roastLevel={coffee.roastLevel}
          />
        </Link>
        {coffee.isPublic ? <span className="coffee-card-badge">Shared</span> : null}
        {dialedIn ? (
          <DialedInChip to={to} count={coffee.wellRatedShotCount ?? 0} steaming={steaming} />
        ) : null}
        {corner ? <div className="coffee-card-corner">{corner}</div> : null}
      </div>

      <div className="coffee-card-body">
        <Link className="item-title coffee-card-title" to={to}>
          {coffee.name}
        </Link>
        <p className="coffee-card-meta">{coffeeMeta(coffee)}</p>
        {byline && coffee.ownerName ? (
          <p className="coffee-card-meta faint">
            by {coffee.ownerName}
            {coffee.cloneCount ? ` · cloned ${coffee.cloneCount}×` : ''}
          </p>
        ) : null}

        {coffee.finishedAt || off != null || action ? (
          <div className="coffee-card-foot">
            {coffee.finishedAt ? (
              <span className="tag">Finished {shortDate(coffee.finishedAt)}</span>
            ) : off != null ? (
              <span className={`tag ${off > 30 ? 'bad' : off < 5 ? '' : 'good'}`}>
                {off}d off roast
              </span>
            ) : null}
            {action ? <div className="coffee-card-action">{action}</div> : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}
