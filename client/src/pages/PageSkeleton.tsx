import { Link, matchPath, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, LayoutGrid, List, Plus } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { coffeesViewAtStart, type CoffeesView } from '../hooks/useCoffeesView';
import { Banner, Segmented } from '../components/ui';
import { ROAST_LEVELS } from '../lib/format';
import {
  CoachSkeleton,
  CoffeeCardSkeleton,
  CoffeeRowSkeleton,
  fillScreen,
  LogbookRowSkeleton,
  Placeholder,
  RecentShotRowSkeleton,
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

// Same labels as the totals, so it wraps to the strip's height and nothing shifts.
export function PendingSummary() {
  return (
    <p className="dash-summary is-pending" aria-hidden="true">
      <span>
        <b>–</b>shots logged
      </span>
      <span>
        <b>–</b>rated 4 stars or better
      </span>
      <span>
        <b>–</b>average time
      </span>
      <span>
        <b>–</b>average ratio
      </span>
      <span>
        <b>–</b>days brewing this month
      </span>
    </p>
  );
}

export function RecentShotsColumns() {
  return (
    <thead>
      <tr>
        <th aria-label="Glass" />
        <th>When</th>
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

// Shaped for a regular: a coach suggestion over their recent shots. Who it is isn't known until the
// shots land, so a first visit (the coach's welcome) or a bag just finished or frozen still changes
// the coach card's height, and the dial-in card holds a narrow screen's height, not the strip's.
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
      <section className="card">
        <div className="card-head">
          <h2>Recent shots</h2>
          <Link to="/shots">
            All shots <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
        <table className="table">
          <RecentShotsColumns />
          <tbody>
            {Array.from({ length: RECENT_SHOTS }, (_, i) => (
              <RecentShotRowSkeleton key={i} index={i} />
            ))}
          </tbody>
        </table>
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
  onAdd,
}: {
  view: CoffeesView;
  onView?: (view: CoffeesView) => void;
  onAdd?: () => void;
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
        <button className="btn btn-primary" onClick={onAdd}>
          Add coffee
        </button>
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

export function ExploreHead({ canProfile, signedIn }: { canProfile: boolean; signedIn: boolean }) {
  return (
    <div className="page-head">
      <h1>Explore</h1>
      <p>
        {canProfile ? 'Coffees and profiles' : 'Coffees'} other people have published.
        {signedIn ? ' Clone anything onto your own shelf.' : null}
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

export function ExploreCoffeeFilters({
  q = '',
  onQ,
  roast = '',
  onRoast,
}: {
  q?: string;
  onQ?: (q: string) => void;
  roast?: string;
  onRoast?: (roast: string) => void;
}) {
  return (
    <>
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

// A shared profile's card: name and owner, the curve, then its figures as tags.
const PROFILE_CARD = 330;
export const PROFILE_CURVE_HEIGHT = 150;

function ProfileCardSkeleton({ index }: { index: number }) {
  return (
    <div className="card">
      <div className="spread align-start mb-2">
        <div className="grow min-w-0">
          <span className="item-title card-title">
            <SkeletonText>
              {['Londinium Lever', 'Blooming Espresso', 'Turbo Shot'][index % 3]}
            </SkeletonText>
          </span>
          <div className="small faint">
            <SkeletonText>by Sample Name</SkeletonText>
          </div>
        </div>
      </div>
      <div className="skeleton-block" style={{ height: PROFILE_CURVE_HEIGHT }} />
      <div className="row-wrap small mt-2">
        {['200°F', '18 → 36 g', '1:2', '30s', '4 stages'].map((tag) => (
          <span key={tag} className="tag mono skeleton-block">
            {tag}
          </span>
        ))}
      </div>
    </div>
  );
}

export function ExploreProfilesSkeleton() {
  return (
    <div className="grid grid-2">
      {Array.from({ length: 2 * fillScreen(PROFILE_CARD) }, (_, i) => (
        <ProfileCardSkeleton key={i} index={i} />
      ))}
    </div>
  );
}

export function ShotsHead({ back }: { back?: { back: string } }) {
  return (
    <div className="page-head spread">
      <h1>Shot log</h1>
      {/* Phones have the tab bar's Log shot; head-log hides this one there. */}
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

// Shaped like the coffee page; the gap above the title stands in for its back link.
export function CoffeeDetailSkeleton() {
  return (
    <div className="bag-page">
      <span className="skeleton-line bag-skeleton-title" />
      <section className="card bag-sheet">
        <div className="bag-photo-stage">
          <div className="bag-photo" />
        </div>
        <div className="skeleton">
          {Array.from({ length: 5 }, (_, i) => (
            <span key={i} className="skeleton-line" />
          ))}
        </div>
      </section>
    </div>
  );
}

// Shaped like the shot page, under the back link the page draws while it loads.
export function ShotDetailSkeleton() {
  return (
    <div className="shot-page">
      <span className="skeleton-line shot-skeleton-title" />
      <section className="card shot-sheet">
        <div className="shot-cupstand">
          <span className="shot-skeleton-cup" />
        </div>
        <div className="skeleton">
          {Array.from({ length: 5 }, (_, i) => (
            <span key={i} className="skeleton-line" />
          ))}
        </div>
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
  const { user } = useAuth();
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
  // Signed out, both tabs are on show; a signed-in visitor's controls depend on their bench.
  if (at('/explore') && !user) {
    const tab = address.get('tab') === 'profiles' ? 'profiles' : 'coffees';
    return (
      <>
        <ExploreHead canProfile signedIn={false} />
        <div className="row-wrap mb-4">
          <ExploreTabs tab={tab} />
          {tab === 'coffees' ? <ExploreCoffeeFilters /> : null}
        </div>
        <ExploreSignInBanner tab={tab} />
        {tab === 'coffees' ? <ExploreCoffeesSkeleton /> : <ExploreProfilesSkeleton />}
      </>
    );
  }
  if (at('/coffees/:id')) return <CoffeeDetailSkeleton />;
  if (at('/shots/:id')) {
    return (
      <>
        <header className="page-head">
          <Link className="back small dim" to="/shots">
            <ArrowLeft aria-hidden="true" />
            Shot log
          </Link>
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
