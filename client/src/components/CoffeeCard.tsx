import { useId, useState } from 'react';
import { Compass, PackageCheck, Snowflake } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { DIALED_IN_MIN_RATING, frozenSince, isDialedIn, type Coffee } from '@brewlab/shared';
import { usePrefetchOnIntent } from '../hooks/usePrefetchOnIntent';
import { prefetch } from '../lib/api';
import { coffeeRequests } from '../pages/coffeeRequests';
import { bagAge, freshness, FRESHNESS_LABEL, peakWindow, type Freshness } from '../lib/bags';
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

// Where the open bag stands: finished, in the freezer, its age off roast, or no roast date to tell.
type BagState =
  | { kind: 'finished'; on: string }
  | { kind: 'frozen'; since: string }
  | { kind: 'age'; days: number; freshness: Freshness }
  | { kind: 'undated' };

function bagState(coffee: Coffee): BagState {
  if (coffee.finishedAt) return { kind: 'finished', on: coffee.finishedAt };
  const frozen = frozenSince(coffee);
  if (frozen) return { kind: 'frozen', since: frozen };
  const age = bagAge(coffee);
  if (!age) return { kind: 'undated' };
  // A roast date ahead of today reads as roasted today.
  const days = Math.max(0, age.days);
  return { kind: 'age', days, freshness: freshness(days, peakWindow(coffee.roastLevel)) };
}

// The card's foot: the bag's state as a tag, then how many bags there are.
function bagStatus(coffee: Coffee): React.ReactNode[] {
  const state = bagState(coffee);
  const bags = bagCount(coffee);
  const status: React.ReactNode[] = [];
  if (state.kind === 'finished') {
    status.push(
      <span key="age" className="tag">
        Finished {shortDate(state.on)}
      </span>,
    );
  } else if (state.kind === 'frozen') {
    status.push(
      <span key="age" className="tag cool coffee-card-frozen">
        <Snowflake aria-hidden="true" />
        Frozen {shortDate(state.since)}
      </span>,
    );
  } else if (state.kind === 'age') {
    status.push(
      <span key="age" className={`tag ${FRESHNESS_TAG[state.freshness]}`}>
        {state.days}d off roast
      </span>,
    );
  }
  if (bags) {
    status.push(
      <span
        key="bags"
        role="img"
        aria-label={bags.label}
        title={bags.label}
        className={`coffee-card-bags${bags.frozen ? ' is-frozen' : ''}`}
      >
        <CoffeeBagIcon aria-hidden="true" />
        <span className="coffee-card-bags-count">{bags.total}</span>
      </span>,
    );
  }
  return status;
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
  const status = bagStatus(coffee);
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

        {status.length || action ? (
          <div className="coffee-card-foot">
            {status}
            {action ? <div className="coffee-card-action">{action}</div> : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

// The row's account of the bag: a mark, what it is, then a quieter word on it. No roast date is
// said plainly, with no mark, though it keeps the mark's place so the words line up.
function RowState({ state }: { state: BagState }) {
  const [mark, lead, note] =
    state.kind === 'finished'
      ? [<PackageCheck key="m" />, `Finished ${shortDate(state.on)}`, null]
      : state.kind === 'frozen'
        ? [<Snowflake key="m" />, `Frozen ${shortDate(state.since)}`, null]
        : state.kind === 'age'
          ? [
              <span key="m" className="coffee-row-dot" />,
              <>
                <span className="coffee-row-days">{state.days}</span>{' '}
                {state.days === 1 ? 'day' : 'days'} off roast
              </>,
              FRESHNESS_LABEL[state.freshness],
            ]
          : [null, 'No roast date', null];
  return (
    <p className={`coffee-row-state is-${state.kind === 'age' ? state.freshness : state.kind}`}>
      <span className="coffee-row-mark" aria-hidden="true">
        {mark}
      </span>
      <span className="coffee-row-lead">{lead}</span>
      {note ? <span className="coffee-row-note">{note}</span> : null}
    </p>
  );
}

// The shelf's list view: one line of a shelf register. `corner` holds the row's actions.
export function CoffeeRow({
  coffee,
  corner,
  eager = false,
}: {
  coffee: Coffee;
  corner?: React.ReactNode;
  eager?: boolean;
}) {
  const bags = bagCount(coffee);
  const dialedIn = isDialedIn(coffee.wellRatedShotCount);
  const meta = coffeeMeta(coffee);
  const to = `/coffees/${coffee.id}`;
  const [steaming, setSteaming] = useState(false);
  const prefetchOnIntent = usePrefetchOnIntent();
  const intent = prefetchOnIntent(() => prefetch(Object.values(coffeeRequests(coffee.id))));
  return (
    <article
      className="coffee-row"
      onPointerEnter={() => setSteaming(true)}
      onPointerLeave={() => setSteaming(false)}
      onFocus={() => setSteaming(true)}
      onBlur={() => setSteaming(false)}
    >
      <Link to={to} tabIndex={-1} aria-hidden="true" className="coffee-row-photo" {...intent}>
        <CoffeePhoto
          src={coffee.photoUrl}
          roaster={coffee.roaster}
          roastLevel={coffee.roastLevel}
          eager={eager}
        />
      </Link>
      <div className="coffee-row-name">
        <Link className="coffee-row-title" to={to} {...intent}>
          {coffee.name}
        </Link>
        {meta ? <p className="coffee-row-meta">{meta}</p> : null}
        {dialedIn || coffee.isPublic ? (
          <div className="coffee-row-marks">
            {dialedIn ? (
              <DialedInChip to={to} count={coffee.wellRatedShotCount ?? 0} steaming={steaming} />
            ) : null}
            {coffee.isPublic ? (
              <span className="coffee-row-shared">
                <Compass aria-hidden="true" />
                Shared
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="coffee-row-facts">
        <RowState state={bagState(coffee)} />
        {bags ? (
          <span
            role="img"
            aria-label={bags.label}
            title={bags.label}
            className={`coffee-row-bags${bags.frozen ? ' is-frozen' : ''}`}
          >
            <CoffeeBagIcon aria-hidden="true" />
            <span className="coffee-row-count">{bags.total}</span>
          </span>
        ) : null}
      </div>
      {corner ? <div className="coffee-row-actions">{corner}</div> : null}
    </article>
  );
}
