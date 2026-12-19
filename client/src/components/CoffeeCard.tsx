import { useId, useState } from 'react';
import { Snowflake } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { DIALED_IN_MIN_RATING, frozenSince, isDialedIn, type Coffee } from '@brewlab/shared';
import { usePrefetchOnIntent } from '../hooks/usePrefetchOnIntent';
import { prefetch } from '../lib/api';
import { coffeeRequests } from '../pages/coffeeRequests';
import { bagAge, freshness, peakWindow, type Freshness } from '../lib/bags';
import { shortDate } from '../lib/format';
import { CoffeeBagIcon } from './CoffeeBagIcon';
import CoffeePhoto from './CoffeePhoto';
import { Coffee as SteamingCup } from './NavIcons';

const FRESHNESS_TAG: Record<Freshness, string> = { resting: '', window: 'good', past: 'bad' };

// Hidden without spares: a lone open bag is every card's default.
function bagCount(
  coffee: Pick<Coffee, 'finishedAt' | 'freezer' | 'spareBags'>,
): { total: number; label: string; frozen: boolean } | null {
  const spares = coffee.spareBags.length;
  if (!spares) return null;
  const open = coffee.finishedAt == null;
  const frozenSpares = coffee.spareBags.filter((s) => frozenSince(s) != null).length;
  const where =
    frozenSpares === 0
      ? ''
      : frozenSpares === spares
        ? spares === 1
          ? ', in the freezer'
          : ', all in the freezer'
        : `, ${frozenSpares} in the freezer`;
  const total = spares + (open ? 1 : 0);
  const label = open
    ? `${total} bags: the open one and ${spares} ${spares === 1 ? 'spare' : 'spares'}${where}`
    : `${spares} spare ${spares === 1 ? 'bag' : 'bags'}${where}`;
  const frozen = frozenSpares === spares && (!open || frozenSince(coffee) != null);
  return { total, label, frozen };
}

// Roaster · Origin, Region · Process · Roast: one line for what a bag is.
export function coffeeMeta(c: Coffee): string {
  const place = [c.origin, c.region].filter(Boolean).join(', ');
  return [c.roaster, place, c.process, c.roastLevel ? `${c.roastLevel} roast` : null]
    .filter(Boolean)
    .join(' · ');
}

// On touch there's no hover, so a tap shows the why; with a mouse a click opens the coffee like the photo.
function DialedInChip({
  to,
  count,
  steaming,
}: {
  to: string | null;
  count: number;
  steaming: boolean;
}) {
  const navigate = useNavigate();
  const tip = useId();
  const open = () => {
    if (to && window.matchMedia?.('(hover: hover)').matches) navigate(to);
  };
  return (
    // The label keeps the tooltip out of the name; it is the description instead.
    <button
      type="button"
      className="dialed-chip"
      aria-label="Dialed in"
      aria-describedby={tip}
      onClick={open}
    >
      <SteamingCup animate={steaming} className="dialed-chip-cup" />
      Dialed in
      <span className="dialed-chip-tip" role="tooltip" id={tip}>
        {count} shots rated {DIALED_IN_MIN_RATING} stars or more
      </span>
    </button>
  );
}

// About the first screenful of a card grid, which runs up to four across: their photos load eagerly.
export const EAGER_CARDS = 4;

// `corner` sits over the photo's top right, `action` at the card's foot, `byline` names who shared it.
// `eager` loads the photo at once, for cards in the first screenful.
// `linked` false drops the links to the coffee's page, for visitors who can't open it.
export default function CoffeeCard({
  coffee,
  corner,
  action,
  byline = false,
  eager = false,
  linked = true,
}: {
  coffee: Coffee;
  corner?: React.ReactNode;
  action?: React.ReactNode;
  byline?: boolean;
  eager?: boolean;
  linked?: boolean;
}) {
  const frozen = coffee.finishedAt ? null : frozenSince(coffee);
  const age = coffee.finishedAt || frozen ? null : bagAge(coffee);
  // A roast date ahead of today reads as roasted today.
  const off = age == null ? null : Math.max(0, age.days);
  const bags = bagCount(coffee);
  const dialedIn = isDialedIn(coffee.wellRatedShotCount);
  const to = linked ? `/coffees/${coffee.id}` : null;
  // Always tracked, so the steam can't stick on if the chip comes and goes mid-hover.
  const [steaming, setSteaming] = useState(false);
  // On the links only: the card's own actions, such as pin, write and would throw the load away.
  const prefetchOnIntent = usePrefetchOnIntent();
  const intent = prefetchOnIntent(() => prefetch(Object.values(coffeeRequests(coffee.id))));
  const photo = (
    <CoffeePhoto
      src={coffee.photoUrl}
      roaster={coffee.roaster}
      roastLevel={coffee.roastLevel}
      eager={eager}
    />
  );
  return (
    <article
      className="coffee-card"
      onPointerEnter={() => setSteaming(true)}
      onPointerLeave={() => setSteaming(false)}
      onFocus={() => setSteaming(true)}
      onBlur={() => setSteaming(false)}
    >
      <div className="coffee-card-media">
        {/* A bigger pointer target; the title below is the link keyboards and screen readers use. */}
        {to ? (
          <Link to={to} tabIndex={-1} aria-hidden="true" className="coffee-card-photo" {...intent}>
            {photo}
          </Link>
        ) : (
          <div className="coffee-card-photo">{photo}</div>
        )}
        {coffee.isPublic ? <span className="coffee-card-badge">Shared</span> : null}
        {dialedIn ? (
          <DialedInChip to={to} count={coffee.wellRatedShotCount ?? 0} steaming={steaming} />
        ) : null}
        {corner ? <div className="coffee-card-corner">{corner}</div> : null}
      </div>

      <div className="coffee-card-body">
        {to ? (
          <Link className="item-title coffee-card-title" to={to} {...intent}>
            {coffee.name}
          </Link>
        ) : (
          <span className="item-title coffee-card-title">{coffee.name}</span>
        )}
        <p className="coffee-card-meta">{coffeeMeta(coffee)}</p>
        {byline && coffee.ownerName ? (
          <p className="coffee-card-meta faint">
            by {coffee.ownerName}
            {coffee.cloneCount ? ` · cloned ${coffee.cloneCount}×` : ''}
          </p>
        ) : null}

        {coffee.finishedAt || frozen || off != null || bags || action ? (
          <div className="coffee-card-foot">
            {coffee.finishedAt ? (
              <span className="tag">Finished {shortDate(coffee.finishedAt)}</span>
            ) : frozen ? (
              <span className="tag cool coffee-card-frozen">
                <Snowflake aria-hidden="true" />
                Frozen {shortDate(frozen)}
              </span>
            ) : off != null ? (
              <span
                className={`tag ${FRESHNESS_TAG[freshness(off, peakWindow(coffee.roastLevel))]}`}
              >
                {off}d off roast
              </span>
            ) : null}
            {bags ? (
              <span
                role="img"
                aria-label={bags.label}
                title={bags.label}
                className={`coffee-card-bags${bags.frozen ? ' is-frozen' : ''}`}
              >
                <CoffeeBagIcon aria-hidden="true" />
                <span className="coffee-card-bags-count">{bags.total}</span>
              </span>
            ) : null}
            {action ? <div className="coffee-card-action">{action}</div> : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}
