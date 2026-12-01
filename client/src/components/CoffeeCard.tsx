import { Link } from 'react-router-dom';
import { BadgeCheck } from 'lucide-react';
import { DIALED_IN_MIN_RATING, isDialedIn, type Coffee } from '@brewlab/shared';
import { daysOffRoast } from '../lib/format';
import CoffeePhoto from './CoffeePhoto';

/** Roaster · Origin, Region · Process · Roast: one line for what a bag is. */
export function coffeeMeta(c: Coffee): string {
  const place = [c.origin, c.region].filter(Boolean).join(', ');
  return [c.roaster, place, c.process, c.roastLevel ? `${c.roastLevel} roast` : null]
    .filter(Boolean)
    .join(' · ');
}

/**
 * A bag on a shelf: its photo, its name, one line of what it is, and how fresh
 * it is. Everything else (tasting notes, shots, ratings) is on its own page.
 *
 * `corner` sits over the photo's top right: the actions you reach for often
 * (pin, the more menu). `action` sits at the foot of the card (Explore's
 * Clone). `byline` adds who shared it, for coffees that aren't yours.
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
  const off = daysOffRoast(coffee.roastDate);
  const dialedIn = isDialedIn(coffee.wellRatedShotCount);
  const to = `/coffees/${coffee.id}`;
  return (
    <article className="coffee-card">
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

        {off != null || dialedIn || action ? (
          <div className="coffee-card-foot">
            {off != null ? (
              <span className={`tag ${off > 30 ? 'bad' : off < 5 ? '' : 'good'}`}>
                {off}d off roast
              </span>
            ) : null}
            {dialedIn ? (
              <span className="stamp" tabIndex={0}>
                <BadgeCheck aria-hidden="true" />
                Dialed in
                <span className="stamp-tip" role="tooltip">
                  {coffee.wellRatedShotCount} shots rated {DIALED_IN_MIN_RATING} stars or more
                </span>
              </span>
            ) : null}
            {action ? <div className="coffee-card-action">{action}</div> : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}
