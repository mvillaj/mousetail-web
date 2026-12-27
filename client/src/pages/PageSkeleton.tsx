import { Link, matchPath, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  LayoutGrid,
  List,
  Milk,
  PackageCheck,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import { Popover } from '@base-ui/react/popover';
import type { ReactNode, Ref } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { ArrowRight as SendArrow, Copy as CopyIcon } from '../components/NavIcons';
import { curveBarFraction } from '../components/charts';
import { useProfileCurves } from '../hooks/useProfileCurves';
import { formatTemp } from '@brewlab/shared';
import { useAuth } from '../lib/auth';
import { useTempUnit } from '../hooks/useTempUnit';
import { useMachines } from '../lib/machines';
import { coffeesViewAtStart, type CoffeesView } from '../hooks/useCoffeesView';
import { Banner, Segmented } from '../components/ui';
import Checkbox from '../components/Checkbox';
import { ROAST_LEVELS } from '../lib/format';
import {
  BagDialInSkeleton,
  BagShotsSkeleton,
  BagSummarySkeleton,
  CoachSkeleton,
  CoffeeCardSkeleton,
  CoffeeRowSkeleton,
  ConfidenceSkeleton,
  fillScreen,
  LogbookRowSkeleton,
  Placeholder,
  RecentShotRowSkeleton,
  ShotCoachSkeleton,
  SkeletonText,
} from '../components/Skeletons';

// Each page's loading layout, in the main bundle: the app's own loading screen and the wait for a
// page's code draw the same one the page draws once it is here, so nothing moves between them.

// Rough sizes for filling the screen; more items than fit only run on below it.
// The shelf's columns are at least this wide, and a card is its 4:3 photo over this much text.
const SHELF_MIN_COLUMN = 300;
const CARD_TEXT_HEIGHT = 110;
// A row of the shelf's list view, with its hairline.
const SHELF_ROW = 98;
// The main column, after the sidebar and padding, as a share of the window.
const MAIN_SHARE = 0.8;
// A shot log entry: a table row on a wide screen, a stacked entry on a narrow one. The table only
// lays out above 1000px of log, so a window that size or less always gets entries.
const LOGBOOK_ROW = 46;
const LOGBOOK_ENTRY = 96;
const LOGBOOK_TABLE_FROM = 1000;

function shelfCards(): number {
  const main = window.innerWidth * MAIN_SHARE;
  const columns = Math.max(1, Math.floor(main / SHELF_MIN_COLUMN));
  const cardHeight = (main / columns) * 0.75 + CARD_TEXT_HEIGHT;
  return columns * fillScreen(cardHeight);
}

function logbookRows(): number {
  return fillScreen(window.innerWidth > LOGBOOK_TABLE_FROM ? LOGBOOK_ROW : LOGBOOK_ENTRY);
}
// The home page lists this many recent shots.
export const RECENT_SHOTS = 6;
// The cup, pulled time, coffee, grind, dose → yield, time and rating.
export const RECENT_COLUMNS = 7;
// Every column of the shot log, the cup's included, so a day's heading spans the whole table.
export const LOGBOOK_COLUMNS = 10;

// With no line yet, a no-break space holds its place.
export function DashboardHead({ line, log }: { line?: string; log: boolean }) {
  const { user } = useAuth();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Morning' : hour < 18 ? 'Afternoon' : 'Evening';
  const firstName = user?.displayName?.split(' ')[0];
  return (
    <div className="page-head spread">
      <div>
        <h1>
          {greeting}
          {firstName ? `, ${firstName}` : ''}
        </h1>
        <p>{line ?? '\u00a0'}</p>
      </div>
      {log ? (
        <Link className="btn btn-primary btn-lg head-log" to="/log">
          <Plus aria-hidden="true" />
          Log a shot
        </Link>
      ) : null}
    </div>
  );
}

// Same labels as the totals and values as wide as real ones, so it wraps as they do and nothing shifts.
const SAMPLE_TOTALS = [
  { value: '120', label: 'shots logged' },
  { value: '64', label: 'rated 4 stars or better' },
  { value: '27.6s', label: 'average time' },
  { value: '1:2.1', label: 'average ratio' },
  { value: '12', label: 'days brewing in the past month' },
];

export function PendingSummary() {
  return (
    <p className="dash-summary is-pending" aria-hidden="true">
      {SAMPLE_TOTALS.map(({ value, label }) => (
        <span key={label}>
          <b>
            <SkeletonText>{value}</SkeletonText>
          </b>
          {label}
        </span>
      ))}
    </p>
  );
}

export function RecentShotsHeading() {
  return (
    <div className="card-head">
      <h2>Recent shots</h2>
      <Link to="/shots">
        All shots <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </div>
  );
}

export function RecentShotsColumns() {
  return (
    <thead>
      <tr>
        <th aria-label="Glass" />
        <th>Pulled</th>
        <th>Coffee</th>
        <th>Grind</th>
        <th className="num">Dose → Yield</th>
        <th className="num">Time</th>
        <th>Rating</th>
      </tr>
    </thead>
  );
}

// Holds the shot count's place beside the coffee filter, so the filter doesn't move when it lands.
export function LogbookCountSkeleton() {
  return (
    <span className="logbook-count" aria-hidden="true">
      <SkeletonText>12 shots</SkeletonText>
    </span>
  );
}

// Between one day's shots and a shot a day: every day has a heading, so the rows move least either way.
const SAMPLE_DAYS = ['Today', 'Yesterday', 'Friday'];
const SHOTS_PER_DAY = RECENT_SHOTS / SAMPLE_DAYS.length;

// Shaped for a regular: a coach suggestion over their recent shots. Who it is isn't known until the
// shots land, so a first visit (the coach's welcome) or a bag just finished or frozen still changes
// the coach card's height, and stacked, the dial-in card holds the height of a strip with changes.
export function DashboardBodySkeleton() {
  return (
    <>
      <div className="dash-top">
        <CoachSkeleton />
        <section className="card dialin-card" aria-busy="true">
          <div className="card-head">
            <h2>Dial-in</h2>
          </div>
          <p className="faint small">Loading…</p>
        </section>
      </div>
      <PendingSummary />
      <section className="recent-shots">
        <RecentShotsHeading />
        <div className="recent-log">
          <table className="table recent-table">
            <RecentShotsColumns />
            {SAMPLE_DAYS.map((day, d) => (
              <tbody key={day}>
                <tr className="logbook-day">
                  <th colSpan={RECENT_COLUMNS} scope="rowgroup">
                    <span className="logbook-date">
                      <SkeletonText>{day}</SkeletonText>
                    </span>
                  </th>
                </tr>
                {Array.from({ length: SHOTS_PER_DAY }, (_, i) => (
                  <RecentShotRowSkeleton key={i} index={d * SHOTS_PER_DAY + i} />
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </section>
    </>
  );
}

const COFFEES_VIEWS = [
  { value: 'cards', label: 'Card view', icon: LayoutGrid },
  { value: 'list', label: 'List view', icon: List },
] as const;

export function CoffeesHead({
  view,
  onView,
}: {
  view: CoffeesView;
  onView?: (view: CoffeesView) => void;
}) {
  return (
    <div className="page-head spread">
      <h1>My coffees</h1>
      <div className="page-head-actions">
        <Segmented
          label="Show coffees as"
          options={COFFEES_VIEWS}
          value={view}
          onChange={(v) => onView?.(v)}
        />
        <Link className="btn btn-primary" to="/coffees/new">
          Add coffee
        </Link>
      </div>
    </div>
  );
}

export function ShelfSkeleton({ view }: { view: CoffeesView }) {
  if (view === 'list') {
    return (
      <div className="shelf-sheet">
        <section className="shelf-group">
          <h2 className="shelf-label">
            <SkeletonText>Pinned</SkeletonText>
          </h2>
          <div className="shelf-list">
            {Array.from({ length: fillScreen(SHELF_ROW) }, (_, i) => (
              <CoffeeRowSkeleton key={i} index={i} />
            ))}
          </div>
        </section>
      </div>
    );
  }
  return (
    <section className="shelf-group">
      {/* A shelf with a pinned, frozen or finished bag opens under a label; one with none moves up. */}
      <h2 className="shelf-label">
        <SkeletonText>Pinned</SkeletonText>
      </h2>
      <div className="grid grid-2 shelf-grid">
        {Array.from({ length: shelfCards() }, (_, i) => (
          <CoffeeCardSkeleton key={i} index={i} />
        ))}
      </div>
    </section>
  );
}

export function ExploreHead({ canProfile }: { canProfile: boolean }) {
  return (
    <div className="page-head">
      <h1>Explore</h1>
      <p>
        {canProfile
          ? 'Discover coffees and brew profiles shared by other users.'
          : 'Discover coffees shared by other users.'}
      </p>
    </div>
  );
}

export type ExploreTab = 'coffees' | 'profiles';

export function ExploreTabs({
  tab,
  onChange,
}: {
  tab: ExploreTab;
  onChange?: (tab: ExploreTab) => void;
}) {
  return (
    <Segmented
      value={tab}
      onChange={(t) => onChange?.(t)}
      options={[
        { value: 'coffees', label: 'Coffees' },
        { value: 'profiles', label: 'Profiles' },
      ]}
    />
  );
}

// The phone's width, as in the stylesheet's breakpoints.
const PHONE = '(max-width: 600px)';

// The Explore controls. Wide, they run in one wrapping row: tabs, Hide mine, search, roast level.
// On a phone the tabs take a row, then search and a Filters button share one; roast level and Hide
// mine move into the button's popover, and what is on shows under the toolbar, only while it is on.
// With no handlers it is the page's loading shape.
export function ExploreBar({
  tab,
  onTab,
  showTabs,
  q = '',
  onQ,
  roast = '',
  onRoast,
  hideMine = false,
  onHideMine,
  mine,
}: {
  tab: ExploreTab;
  onTab?: (tab: ExploreTab) => void;
  showTabs: boolean;
  q?: string;
  onQ?: (q: string) => void;
  roast?: string;
  onRoast?: (roast: string) => void;
  hideMine?: boolean;
  onHideMine?: (hide: boolean) => void;
  // The Hide mine toggle, for a signed-in visitor.
  mine?: ReactNode;
}) {
  const phone = useMediaQuery(PHONE);
  const tabs = showTabs ? <ExploreTabs tab={tab} onChange={onTab} /> : null;

  if (!phone) {
    return (
      <div className="row-wrap mb-4">
        {tabs}
        {tab === 'coffees' ? (
          <>
            {mine}
            <input
              className="max-w-md"
              placeholder="Search roaster, origin, varietal…"
              value={q}
              onChange={(e) => onQ?.(e.target.value)}
            />
            <select className="max-w-sm" value={roast} onChange={(e) => onRoast?.(e.target.value)}>
              <option value="">Any roast level</option>
              {ROAST_LEVELS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </>
        ) : null}
      </div>
    );
  }

  // Sentence case: the first label starts the line.
  const active = [
    ...(roast ? [`${roast.charAt(0).toUpperCase()}${roast.slice(1)} roast`] : []),
    ...(hideMine ? ['Hiding mine'] : []),
  ];
  const reset = () => {
    onRoast?.('');
    onHideMine?.(false);
  };
  return (
    <div className="explore-bar mb-4">
      {tabs}
      {tab === 'coffees' ? (
        <>
          <div className="explore-toolbar">
            <div className="explore-search">
              <Search aria-hidden="true" />
              <input
                type="search"
                aria-label="Search coffees"
                placeholder="Search coffees"
                value={q}
                onChange={(e) => onQ?.(e.target.value)}
              />
            </div>
            <Popover.Root>
              <Popover.Trigger
                className="explore-filters"
                data-active={active.length ? '' : undefined}
              >
                <SlidersHorizontal aria-hidden="true" />
                Filters
                {active.length ? (
                  <span className="explore-filters-count">{active.length}</span>
                ) : null}
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Positioner sideOffset={6} align="end">
                  <Popover.Popup className="explore-popup" aria-label="Filters">
                    <div role="radiogroup" aria-label="Roast level" className="explore-options">
                      {['', ...ROAST_LEVELS].map((r) => (
                        <label key={r} className="explore-option">
                          <input
                            type="radio"
                            name="explore-roast"
                            checked={roast === r}
                            onChange={() => onRoast?.(r)}
                          />
                          {r ? r.charAt(0).toUpperCase() + r.slice(1) : 'Any roast'}
                          <Check aria-hidden="true" />
                        </label>
                      ))}
                    </div>
                    {mine ? (
                      <>
                        <hr className="explore-rule" />
                        <label className="explore-option">
                          <Checkbox
                            checked={hideMine}
                            onCheckedChange={(next) => onHideMine?.(next)}
                          />
                          Hide my coffees
                        </label>
                      </>
                    ) : null}
                    {active.length ? (
                      <button
                        type="button"
                        className="explore-option explore-reset"
                        onClick={reset}
                      >
                        Reset filters
                      </button>
                    ) : null}
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
          </div>
          {active.length ? (
            <div className="explore-active">
              <p>{active.join(' · ')}</p>
              <button type="button" onClick={reset}>
                Clear all
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export function ExploreSignInBanner({ tab }: { tab: ExploreTab }) {
  return (
    <div className="mb-4">
      <Banner kind="info">
        <Link className="link" to="/sign-in">
          Sign in
        </Link>{' '}
        or{' '}
        <Link className="link" to="/sign-up">
          sign up
        </Link>{' '}
        {tab === 'coffees'
          ? 'to clone coffees onto your shelf.'
          : 'to send profiles straight to your machine, save a copy or share them.'}
      </Banner>
    </div>
  );
}

export function ExploreCoffeesSkeleton() {
  return (
    <div className="grid grid-2 shelf-grid">
      {Array.from({ length: shelfCards() }, (_, i) => (
        <CoffeeCardSkeleton key={i} index={i} byline />
      ))}
    </div>
  );
}

// A shared profile's recipe sheet: name and owner, the curve, then its four figures. The page's
// sheets are taller than this in a narrow column, but only run on below the screen.
const PROFILE_CARD = 470;
// The chart's drawn width, which its height scales against.
const PROFILE_CURVE_WIDTH = 720;

function ProfileCardSkeleton({
  index,
  source,
  foot,
  curveH,
  plotRef,
}: {
  index: number;
  source: string;
  foot: ReactNode;
  curveH: number;
  plotRef?: Ref<HTMLDivElement>;
}) {
  const tempUnit = useTempUnit();
  return (
    <div className="profile-recipe">
      <div className="profile-recipe-head">
        <h2 className="profile-recipe-name">
          <SkeletonText>
            {['Londinium Lever', 'Blooming Espresso', 'Turbo Shot'][index % 3]}
          </SkeletonText>
        </h2>
      </div>
      <p className="profile-recipe-source">
        <SkeletonText>{source}</SkeletonText>
      </p>
      <div className="profile-recipe-plot" ref={plotRef}>
        <div className="profile-recipe-axis" aria-hidden="true" />
        <div>
          <div
            className="skeleton-block"
            style={{
              aspectRatio: `${PROFILE_CURVE_WIDTH} / ${curveH}`,
              // Only the plot is a bar, from the 9 bar gridline to the baseline, as the drawn chart's is.
              clipPath: `inset(${curveBarFraction(9, curveH) * 100}% 0 ${(1 - curveBarFraction(0, curveH)) * 100}% 0)`,
            }}
          />
          <div className="profile-recipe-ticks" />
        </div>
      </div>
      <div className="profile-recipe-readout">
        <dl>
          {[
            ['Temperature', formatTemp(93.88, tempUnit)],
            ['Dose → yield', '18→45 g'],
            ['Duration', '30 s'],
            ['Ratio', '1:2.5'],
          ].map(([label, sample]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className="skeleton-block">{sample}</dd>
            </div>
          ))}
        </dl>
      </div>
      {/* Most shared profiles carry a line of description, and a row's cards share its height. */}
      <p className="profile-recipe-note">
        <SkeletonText>
          A short note on what this profile is for, and which coffees suit it.
        </SkeletonText>
      </p>
      {foot ? <div className="profile-recipe-foot">{foot}</div> : null}
    </div>
  );
}

function ProfileCardsSkeleton({ source, foot }: { source: string; foot: ReactNode }) {
  const { plotRef, curveH } = useProfileCurves(null);
  return (
    <div className="grid profile-recipes">
      {Array.from({ length: 2 * fillScreen(PROFILE_CARD) }, (_, i) => (
        <ProfileCardSkeleton
          key={i}
          index={i}
          source={source}
          foot={foot}
          curveH={curveH}
          plotRef={i === 0 ? plotRef : undefined}
        />
      ))}
    </div>
  );
}

// `actions`: a signed-in visitor's cards close on Clone and Send to Fellow, which signed out has none of.
export function ExploreProfilesSkeleton({ actions = false }: { actions?: boolean }) {
  return (
    <ProfileCardsSkeleton
      source="by Sample Name"
      foot={
        actions ? (
          <div className="profile-recipe-actions">
            <span className="btn btn-sm btn-ghost clone-btn skeleton-block">
              <span className="clone-label-sample">
                <CopyIcon animate={false} />
                Clone
              </span>
            </span>
            <span className="btn btn-sm send-action skeleton-block">
              Send to Fellow
              <SendArrow className="send-action-arrow" animate={false} />
            </span>
          </div>
        ) : null
      }
    />
  );
}

// `onNew` is the page's own; the loading screen draws the button without one.
export function ProfilesHead({ onNew }: { onNew?: () => void }) {
  return (
    <div className="page-head spread">
      <div>
        <h1>Brew profiles</h1>
        <p>Create and manage extraction profiles for your Fellow ES1.</p>
      </div>
      <button className="btn btn-primary" onClick={onNew}>
        New profile
      </button>
    </div>
  );
}

// The user's own profiles: each card closes on its sync state, as the page's do.
export function ProfilesSkeleton() {
  return (
    <ProfileCardsSkeleton
      source="Custom profile"
      foot={
        <span>
          <SkeletonText>Not sent to Fellow</SkeletonText>
        </span>
      }
    />
  );
}

export function ShotsHead({ back }: { back?: { back: string } }) {
  return (
    <div className="page-head spread">
      <h1>Shot log</h1>
      {/* Phones have it in the menu or the tab bar; head-log hides this one there. */}
      <Link className="btn btn-primary head-log" to="/log" state={back}>
        Log a shot
      </Link>
    </div>
  );
}

export function LogbookColumns() {
  return (
    <thead>
      <tr>
        <th className="logbook-col-taste">
          <span className="sr-only">Taste</span>
        </th>
        <th>Pulled</th>
        <th>Coffee</th>
        <th>Grinder</th>
        <th className="num logbook-col-grind">Grind</th>
        <th className="num logbook-col-dose">Dose → Yield</th>
        <th className="num logbook-col-ratio">Ratio</th>
        <th className="num logbook-col-time">Time</th>
        <th className="logbook-col-rating">Rating</th>
        <th className="logbook-col-actions">
          <span className="sr-only">Actions</span>
        </th>
      </tr>
    </thead>
  );
}

export function LogbookSkeleton() {
  return (
    <table className="table logbook-table">
      <LogbookColumns />
      <tbody>
        <tr className="logbook-day">
          <th colSpan={LOGBOOK_COLUMNS}>
            <span className="logbook-date">
              <SkeletonText>Wednesday, December 16</SkeletonText>
            </span>
          </th>
        </tr>
        {Array.from({ length: logbookRows() }, (_, i) => (
          <LogbookRowSkeleton key={i} index={i} />
        ))}
      </tbody>
    </table>
  );
}

const SAMPLE_SPECS = [
  { label: 'Origin', value: 'Ethiopia, Guji' },
  { label: 'Process', value: 'Washed' },
  { label: 'Varietal', value: 'Heirloom' },
  { label: 'Altitude', value: '1,900 m' },
  { label: 'Roast', value: 'Light' },
];

// Shaped for an open bag of the reader's own, the usual visit. A finished or frozen bag, or someone
// else's coffee, still changes the dial-in card.
export function CoffeeDetailSkeleton() {
  return (
    <>
      <header className="page-head bag-head">
        <Link className="back small dim" to="/coffees">
          <ArrowLeft aria-hidden="true" />
          My coffees
        </Link>
        <div className="bag-head-row">
          <div>
            <h1>
              <SkeletonText>Ethiopia Guji</SkeletonText>
            </h1>
            <p className="bag-roaster">
              <SkeletonText>Local roaster</SkeletonText>
            </p>
          </div>
          <div className="bag-head-actions">
            <span className="btn btn-primary skeleton-block">
              <PackageCheck />
              Finished the bag
            </span>
            <span className="card-menu">
              <span className="btn btn-ghost btn-icon skeleton-block" />
            </span>
          </div>
        </div>
      </header>
      <div className="bag-page">
        <section className="card bag-sheet">
          <div className="bag-photo-stage">
            <div className="bag-photo skeleton-photo" />
            <div className="fresh-dial" />
          </div>
          <div className="bag-label">
            <p className="bag-roasted small">
              <SkeletonText>Roasted Nov 20 In its window</SkeletonText>
            </p>
            <dl className="spec-label">
              {SAMPLE_SPECS.map(({ label, value }) => (
                <div key={label}>
                  <dt>
                    <SkeletonText>{label}</SkeletonText>
                  </dt>
                  <dd>
                    <SkeletonText>{value}</SkeletonText>
                  </dd>
                </div>
              ))}
            </dl>
            <p className="bag-notes">
              <SkeletonText>Tastes of peach, jasmine and black tea</SkeletonText>
            </p>
          </div>
        </section>
        <section className="card bag-dialin">
          <div className="card-head">
            <h2>Dialing in</h2>
            <ConfidenceSkeleton />
          </div>
          <BagDialInSkeleton />
          <div className="bag-dialin-actions">
            <span className="btn skeleton-block">
              <Plus />
              Log a shot
            </span>
          </div>
        </section>
        <section className="card bag-shots-card">
          <div className="card-head">
            <h2>Shots by bag</h2>
            <BagSummarySkeleton />
          </div>
          <BagShotsSkeleton />
        </section>
      </div>
    </>
  );
}

// The shot page's title and actions, under the back link the page draws while it loads.
export function ShotHeadSkeleton() {
  return (
    <div className="bag-head-row">
      <div>
        <h1>
          <SkeletonText>Ethiopia Guji</SkeletonText>
        </h1>
        <p>
          <SkeletonText>Pulled Wednesday, December 16 at 7:42 AM</SkeletonText>
        </p>
      </div>
      <div className="bag-head-actions shot-head-actions">
        <span className="btn btn-primary shot-log-another skeleton-block">
          <RotateCcw />
          Log another like this
        </span>
        <span className="card-menu">
          <span className="btn btn-ghost btn-icon skeleton-block" />
        </span>
      </div>
    </div>
  );
}

const SAMPLE_READOUT = [
  { label: 'Time', value: '28s' },
  { label: 'In → out', value: '18 → 36g' },
  { label: 'Ratio', value: '1:2' },
  { label: 'Grind', value: '4.2' },
];

const SAMPLE_RECIPE = [
  { label: 'Profile', value: 'Classic' },
  { label: 'Temperature', value: '93°C' },
  { label: 'Grinder', value: 'Ode Gen 2' },
  { label: 'Machine', value: 'Fellow Espresso Series 1' },
];

// The shot's sheet and the coach's line. Shaped for what nearly every shot has: tasting notes and
// extra recipe rows still add to it.
export function ShotDetailSkeleton() {
  return (
    <div className="shot-page">
      <section className="card shot-sheet">
        <div className="shot-cupstand">
          <span className="shot-skeleton-cup" />
          <div className="shot-cupstand-verdict">
            <p className="shot-taste">
              <SkeletonText>Balanced</SkeletonText>
            </p>
            <span className="stars skeleton-text">
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} />
              ))}
            </span>
            <span className="btn btn-ghost btn-sm shot-pour-add skeleton-block">
              <Milk />
              Add your pour
            </span>
          </div>
        </div>
        <div className="shot-body">
          <dl className="shot-readout">
            {SAMPLE_READOUT.map(({ label, value }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  <SkeletonText>{value}</SkeletonText>
                </dd>
              </div>
            ))}
          </dl>
          <dl className="spec-label shot-recipe">
            {SAMPLE_RECIPE.map(({ label, value }) => (
              <div key={label}>
                <dt>
                  <SkeletonText>{label}</SkeletonText>
                </dt>
                <dd>
                  <SkeletonText>{value}</SkeletonText>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
      <section className="shot-coach">
        <ShotCoachSkeleton />
      </section>
    </div>
  );
}

// For a page with no layout of its own here: a title, a line, and a card.
function GenericSkeleton() {
  return (
    <>
      <div className="page-head">
        <span className="skel skel-title" />
        <span className="skel skel-line" />
      </div>
      <span className="skel skel-card" />
    </>
  );
}

// The whole page as it loads, drawn at once: whoever shows it has already waited out the delay.
export function PageSkeleton({ pathname }: { pathname: string }) {
  const { signedIn } = useAuth();
  const { capabilities, ready: benchReady } = useMachines();
  const [address] = useSearchParams();
  const at = (path: string) => matchPath(path, pathname) != null;
  if (at('/')) {
    return (
      <>
        <DashboardHead log={false} />
        <DashboardBodySkeleton />
      </>
    );
  }
  if (at('/coffees')) {
    return (
      <>
        <CoffeesHead view={coffeesViewAtStart()} />
        <ShelfSkeleton view={coffeesViewAtStart()} />
      </>
    );
  }
  if (at('/shots')) {
    return (
      <>
        <ShotsHead />
        <div className="logbook-tools">
          <select aria-label="Filter by coffee">
            <option>All coffees</option>
          </select>
          <LogbookCountSkeleton />
        </div>
        <div className="logbook">
          <LogbookSkeleton />
        </div>
      </>
    );
  }
  if (at('/explore')) {
    const tab = address.get('tab') === 'profiles' ? 'profiles' : 'coffees';
    // Signed out, both tabs are on show.
    if (!signedIn) {
      return (
        <>
          <ExploreHead canProfile />
          <ExploreBar tab={tab} showTabs />
          <ExploreSignInBanner tab={tab} />
          {tab === 'coffees' ? <ExploreCoffeesSkeleton /> : <ExploreProfilesSkeleton />}
        </>
      );
    }
    // Signed in, the tabs depend on the bench. Once it has loaded, as when the page's code is on its
    // way, the page is drawn as it will be. Before, the smallest page, plus Profiles when the address
    // asks for it, which only a bench that can run one would have linked to. Keyed on the session, not
    // the user: the user is null until `/auth/me` returns.
    const canProfile = benchReady ? capabilities.profiling !== 'none' : tab === 'profiles';
    const shown = canProfile ? tab : 'coffees';
    return (
      <>
        <ExploreHead canProfile={canProfile} />
        <ExploreBar
          tab={shown}
          showTabs={canProfile}
          mine={<span className="toggle skeleton-block">Hide mine</span>}
        />
        {shown === 'coffees' ? <ExploreCoffeesSkeleton /> : <ExploreProfilesSkeleton actions />}
      </>
    );
  }
  if (at('/profiles')) {
    return (
      <>
        <ProfilesHead />
        <ProfilesSkeleton />
      </>
    );
  }
  if (at('/coffees/new')) return <GenericSkeleton />;
  if (at('/coffees/:id')) return <CoffeeDetailSkeleton />;
  if (at('/shots/:id')) {
    return (
      <>
        <header className="page-head bag-head shot-head">
          <Link className="back small dim" to="/shots">
            <ArrowLeft aria-hidden="true" />
            Shot log
          </Link>
          <ShotHeadSkeleton />
        </header>
        <ShotDetailSkeleton />
      </>
    );
  }
  return <GenericSkeleton />;
}

// What the shell draws while a page's code is on its way. The shell has just appeared, so the page's
// placeholders appear with it rather than leaving it empty for the rest of the delay.
export function PageFallback({ pathname }: { pathname: string }) {
  return (
    <Placeholder label="Loading page" immediate>
      <PageSkeleton pathname={pathname} />
    </Placeholder>
  );
}
