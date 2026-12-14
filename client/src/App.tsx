import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  matchPath,
  useLocation,
  useNavigationType,
} from 'react-router-dom';
import {
  AnimatePresence,
  useIsPresent,
  useReducedMotion,
  type Transition,
  type Variants,
} from 'motion/react';
import * as m from 'motion/react-m';
import { ChevronDown, LogOut, Palette, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { NO_MACHINE_CAPABILITIES, type MachineCapabilities } from '@brewlab/shared';
import { useAuth } from './lib/auth';
import { useMachines } from './lib/machines';
import { useDelayPassed } from './hooks/useDelayPassed';
import { sidebarStartsOpen, slideProgress, useSidebar } from './hooks/useSidebar';
import { usePageScrollLock } from './hooks/usePageScrollLock';
import { usePageTitle } from './hooks/usePageTitle';
import { useScrollEdges } from './hooks/useScrollEdges';
import { useScrolling } from './hooks/useScrolling';
import { useScrollToTop } from './hooks/useScrollToTop';
import { useBarMinimized } from './hooks/useBarMinimized';
// The two pages a visit opens on ship in the main bundle; the rest load on first visit.
import Landing from './pages/Landing';
import Dashboard from './pages/Dashboard';
import BrandLockup from './components/BrandLockup';
import BrandRing from './components/BrandRing';
import RailLabel from './components/RailLabel';
import * as NavIcons from './components/NavIcons';
import { FinishPicker, ThemeToggle } from './components/Appearance';
import PageErrorBoundary from './components/PageErrorBoundary';
import { Skeleton } from './components/ui';
import { lazyPage } from './lib/lazyPage';

const AuthPage = lazyPage(() => import('./pages/Auth'));
const Shots = lazyPage(() => import('./pages/Shots'));
const LogShot = lazyPage(() => import('./pages/LogShot'));
const ShotDetail = lazyPage(() => import('./pages/ShotDetail'));
const EditShot = lazyPage(() => import('./pages/EditShot'));
const Coffees = lazyPage(() => import('./pages/Coffees'));
const CoffeeDetail = lazyPage(() => import('./pages/CoffeeDetail'));
const Explore = lazyPage(() => import('./pages/Explore'));
const Grinders = lazyPage(() => import('./pages/Grinders'));
const Machines = lazyPage(() => import('./pages/Machines'));
const Profiles = lazyPage(() => import('./pages/Profiles'));
const ProfileEditor = lazyPage(() => import('./pages/ProfileEditor'));
const Fellow = lazyPage(() => import('./pages/Fellow'));
const Changelog = lazyPage(() => import('./pages/Changelog'));
const About = lazyPage(() => import('./pages/About'));
const Account = lazyPage(() => import('./pages/Account'));
const GettingStarted = lazyPage(() => import('./pages/GettingStarted'));
const Privacy = lazyPage(() => import('./pages/Privacy'));
const Terms = lazyPage(() => import('./pages/Terms'));

interface NavLinkDef {
  to: string;
  label: string;
  // For the phone sheet's half-width tiles, where the full label wraps.
  shortLabel?: string;
  icon: NavIcons.NavIcon;
  end?: boolean;
  show: boolean;
}

export function navFor(caps: MachineCapabilities) {
  const groups: { section: string; links: NavLinkDef[] }[] = [
    {
      section: 'Brewing',
      links: [
        { to: '/', label: 'Dashboard', icon: NavIcons.LayoutGrid, end: true, show: true },
        { to: '/shots', label: 'Shot log', icon: NavIcons.Timer, show: true },
        {
          to: '/profiles',
          label: 'Profiles',
          icon: NavIcons.Waves,
          show: caps.profiling !== 'none',
        },
      ],
    },
    {
      section: 'Equipment',
      links: [
        { to: '/machines', label: 'Machines', icon: NavIcons.Coffee, show: true },
        { to: '/grinders', label: 'Grinders', icon: NavIcons.Cog, show: true },
      ],
    },
    {
      section: 'Library',
      links: [
        { to: '/coffees', label: 'My coffees', icon: NavIcons.Bean, show: true },
        { to: '/explore', label: 'Explore', icon: NavIcons.Compass, show: true },
      ],
    },
    {
      section: 'Settings',
      links: [
        { to: '/account', label: 'My account', icon: NavIcons.UserRound, show: true },
        {
          to: '/fellow',
          label: 'Fellow integration',
          shortLabel: 'Fellow',
          icon: NavIcons.FellowMark,
          show: caps.cloud === 'fellow',
        },
      ],
    },
    {
      section: 'About',
      links: [
        {
          to: '/about',
          label: 'About Mousetail',
          shortLabel: 'About',
          icon: NavIcons.MessageCircleCode,
          show: true,
        },
        { to: '/getting-started', label: 'Getting started', icon: NavIcons.Sprout, show: true },
        { to: '/changelog', label: 'Changelog', icon: NavIcons.BookOpen, show: true },
      ],
    },
  ];
  return groups
    .map((g) => ({ ...g, links: g.links.filter((l) => l.show) }))
    .filter((g) => g.links.length > 0);
}

// The whole row, not just the 19px icon, triggers the icon's move.
function NavItem({ link, rail, short }: { link: NavLinkDef; rail: boolean; short: boolean }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <NavLink
      to={link.to}
      end={link.end}
      title={rail ? link.label : undefined}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      // Keyboard focus only, so a click doesn't replay the move.
      onFocus={(e) => setFocused(e.currentTarget.matches(':focus-visible'))}
      onBlur={() => setFocused(false)}
    >
      <link.icon className="nav-icon" animate={hovered || focused} />
      <span className="nav-text">{short ? (link.shortLabel ?? link.label) : link.label}</span>
    </NavLink>
  );
}

// How far in from an edge the sidebar's nav fades; .nav-frame in styles/app/shell/_sidebar.scss.
const NAV_FADE = 52;

function Nav({
  groups,
  rail = false,
  short = false,
  ref,
}: {
  groups: ReturnType<typeof navFor>;
  // Icons only: the names go in tooltips, and stay in the page unseen.
  rail?: boolean;
  short?: boolean;
  ref?: RefObject<HTMLElement | null>;
}) {
  return (
    <nav className="nav" aria-label="Main" ref={ref}>
      {groups.map((group) => (
        <div className="nav-group" key={group.section}>
          <div className="nav-label">{group.section}</div>
          {group.links.map((l) => (
            <NavItem key={l.to} link={l} rail={rail} short={short} />
          ))}
        </div>
      ))}
    </nav>
  );
}

// Scrolls on a short window, with edge fades and a pointer-only chevron; the scrollbar shows only while scrolling.
function SidebarNav({ groups, rail }: { groups: ReturnType<typeof navFor>; rail: boolean }) {
  const nav = useRef<HTMLElement>(null);
  const { above, below } = useScrollEdges(nav);
  const placedAt = useRef<number | null>(null);
  const scrolling = useScrolling(nav, placedAt);
  const { pathname } = useLocation();
  const [gutter, setGutter] = useState<number | null>(null);

  // The scrollbar's reserved width: 4px where the custom one is drawn, 0 where it overlays (Safari).
  useLayoutEffect(() => {
    const el = nav.current;
    if (!el) return;
    // Hidden on a narrow window, so measured again once it shows.
    const read = () => {
      if (el.offsetWidth) setGutter(el.offsetWidth - el.clientWidth);
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const sized = new ResizeObserver(read);
    sized.observe(el);
    return () => sized.disconnect();
  }, []);
  const gutterStyle: (CSSProperties & Record<'--nav-gutter', string>) | undefined =
    gutter == null ? undefined : { '--nav-gutter': `${gutter}px` };

  // Scroll only the nav's own area: scrollIntoView would scroll the page too.
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    let height = el.clientHeight;
    const place = () => {
      const active = el.querySelector<HTMLElement>('a.active');
      if (!active) return;
      // Measured on screen, clear of the fade at either edge (NAV_FADE).
      const view = el.getBoundingClientRect();
      const row = active.getBoundingClientRect();
      const was = el.scrollTop;
      if (row.top < view.top + NAV_FADE) el.scrollTop -= view.top + NAV_FADE - row.top;
      else if (row.bottom > view.bottom - NAV_FADE) {
        el.scrollTop += row.bottom - view.bottom + NAV_FADE;
      }
      if (el.scrollTop !== was) placedAt.current = el.scrollTop;
    };
    place();

    // A shorter window keeps it too, unless it had been scrolled out of view.
    if (typeof ResizeObserver === 'undefined') return;
    const sized = new ResizeObserver(() => {
      const before = height;
      height = el.clientHeight;
      const active = el.querySelector('a.active');
      if (!active || !height || (before && height >= before)) return;
      const top = active.getBoundingClientRect().top - el.getBoundingClientRect().top;
      // From nothing: the window was too narrow for a sidebar, and now isn't.
      if (!before || (top >= 0 && top < before)) place();
    });
    sized.observe(el);
    return () => sized.disconnect();
  }, [pathname]);

  return (
    <div
      className="nav-frame"
      data-more-above={above || undefined}
      data-more-below={below || undefined}
      data-scrolling={scrolling || undefined}
      style={gutterStyle}
    >
      <Nav groups={groups} rail={rail} ref={nav} />
      <button
        type="button"
        className="nav-more"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => {
          const el = nav.current;
          if (!el) return;
          const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          el.scrollBy({ top: el.clientHeight * 0.7, behavior: calm ? 'auto' : 'smooth' });
        }}
      >
        <ChevronDown aria-hidden="true" />
      </button>
    </div>
  );
}

// Desktop puts theme and finish in a popover so the footer stays one line; the rail opens everything; the phone sheet shows it inline.
function Settings({ inline = false, rail = false }: { inline?: boolean; rail?: boolean }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen(!open);
  // The first toggle shuts it for good.
  const [openedIn, setOpenedIn] = useState(rail);
  if (openedIn !== rail) {
    setOpenedIn(rail);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: MouseEvent) => {
      if (!(e.target as Element).closest('.account')) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  const controls = (
    <>
      <h3>Theme</h3>
      <ThemeToggle />
      <h3>Colour</h3>
      <FinishPicker />
    </>
  );
  const initial = user?.displayName?.trim().charAt(0).toUpperCase() || '·';

  return (
    <div className="sidebar-foot">
      {inline ? <div className="settings-inline">{controls}</div> : null}
      <div className="account">
        {inline ? null : rail ? (
          <button
            type="button"
            className="account-initial"
            onClick={toggle}
            aria-expanded={open}
            aria-haspopup="dialog"
            aria-label="Account"
            title={user?.displayName}
          >
            {initial}
          </button>
        ) : (
          <span className="account-initial" aria-hidden="true">
            {initial}
          </span>
        )}
        {/* Out of sight in the rail, so out of reach too. */}
        <div className="account-line" inert={rail}>
          <span className="account-name">{user?.displayName}</span>
          {inline ? null : (
            <button
              className="btn btn-ghost btn-icon"
              onClick={toggle}
              aria-expanded={open}
              aria-haspopup="dialog"
              aria-label="Theme and colour"
              title="Theme and colour"
            >
              <Palette aria-hidden="true" />
            </button>
          )}
          <button
            className="btn btn-ghost btn-icon"
            onClick={logout}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut aria-hidden="true" />
          </button>
        </div>
        {open && !inline ? (
          <div
            className="settings-pop"
            role="dialog"
            aria-label={rail ? 'Account' : 'Theme and colour'}
          >
            {rail ? <div className="settings-name">{user?.displayName}</div> : null}
            {controls}
            {rail ? (
              <button className="btn btn-sm settings-sign-out" onClick={logout}>
                <LogOut aria-hidden="true" />
                Sign out
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

const DESTINATION_TABS = [
  { to: '/', end: true, icon: NavIcons.LayoutGrid, label: 'Home' },
  { to: '/shots', end: false, icon: NavIcons.Timer, label: 'Shots' },
  { to: '/coffees', end: false, icon: NavIcons.Bean, label: 'Coffees' },
] as const;

// Phone navigation: a floating pill of destinations, with Log shot on its own beside it, under the thumb.
// It folds to icons while the page scrolls down; a tap or keyboard focus opens it again.
function TabBar({ moreOpen, onMore }: { moreOpen: boolean; onMore: () => void }) {
  const [minimized, expand] = useBarMinimized();
  const { pathname } = useLocation();
  const active = DESTINATION_TABS.findIndex((t) => matchPath({ path: t.to, end: t.end }, pathname));
  // While no tab is active the highlight fades out where it was; coming back, it fades in under the new tab rather than sliding there.
  const [spot, setSpot] = useState({ active, index: Math.max(active, 0), jump: true });
  if (active !== spot.active) {
    setSpot({ active, index: active < 0 ? spot.index : active, jump: spot.active < 0 });
  }
  // One highlight placed by CSS, not one per tab: a motion layout move fought the bar unfolding under it.
  const highlight: CSSProperties & Record<'--tab-index', number> = { '--tab-index': spot.index };
  return (
    <nav
      className="tabbar"
      aria-label="Main"
      data-minimized={minimized || undefined}
      onClickCapture={expand}
      onFocus={expand}
    >
      <div className="tabbar-pill">
        <span
          className="tab-highlight"
          style={highlight}
          data-hidden={active < 0 || undefined}
          data-jump={spot.jump || undefined}
          aria-hidden="true"
        />
        {DESTINATION_TABS.map(({ to, end, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => `tab${isActive ? ' active' : ''}`}
          >
            {({ isActive }) => (
              <>
                <Icon animate={isActive} />
                <span className="tab-label">{label}</span>
              </>
            )}
          </NavLink>
        ))}
        <button type="button" className="tab" onClick={onMore} aria-haspopup="dialog">
          <NavIcons.Menu animate={moreOpen} />
          <span className="tab-label">More</span>
        </button>
      </div>
      {/* A link, not a button, so a page guarding unsaved work can ask first. */}
      {/* On /log the form's own Log shot is the one press, so the button goes quiet. */}
      <NavLink to="/log" className={({ isActive }) => `tab-log${isActive ? ' active' : ''}`}>
        {({ isActive }) => (
          <span className="tab-log-disc">
            <NavIcons.Plus animate={isActive} />
            <span className="sr-only">Log shot</span>
          </span>
        )}
      </NavLink>
    </nav>
  );
}

// Destinations the tab bar already carries, so the sheet doesn't repeat them.
const IN_TAB_BAR = new Set(['/', '/shots', '/coffees']);

// How long the sheet takes to leave; keep with .sheet-overlay[data-closing].
const SHEET_OUT_MS = 180;

export function MoreSheet({
  groups,
  onClose,
}: {
  groups: ReturnType<typeof navFor>;
  onClose: () => void;
}) {
  const location = useLocation();
  const rest = groups
    .map((g) => ({ ...g, links: g.links.filter((l) => !IN_TAB_BAR.has(l.to)) }))
    .filter((g) => g.links.length > 0);
  const [opened] = useState(location.key);
  // Play the sheet out before unmounting, so it slides away rather than vanishing.
  const [closeTapped, setCloseTapped] = useState(false);
  const close = () => setCloseTapped(true);
  // Close on any navigation: at the tap below, and here for any other.
  const closing = closeTapped || location.key !== opened;
  useEffect(() => {
    if (!closing) return;
    // Matches the exit in styles/app/shell/_mobile-bars.scss; also covers reduced motion, which has none.
    const t = window.setTimeout(onClose, SHEET_OUT_MS);
    return () => window.clearTimeout(t);
  }, [closing, onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setCloseTapped(true);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // Hold the page still so a drag on the sheet never scrolls it.
  usePageScrollLock();
  // onClick, not mousedown: iOS Safari sends no mouse events for a tap on a plain div.
  return (
    <div
      className="sheet-overlay"
      data-closing={closing || undefined}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <div className="sheet" role="dialog" aria-modal="true" aria-label="More">
        <div className="sheet-head">
          <h2>More</h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={close}
            aria-label="Close"
            title="Close"
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <div
          className="sheet-body"
          onClickCapture={(e) => {
            if ((e.target as Element).closest('.nav a')) close();
          }}
        >
          <Nav groups={rest} short />
          <Settings inline />
        </div>
      </div>
    </div>
  );
}

// The rail shows the ring; open, its drop runs along as the word is written. All in the stylesheet.
function SidebarBrand() {
  return (
    <div className="brand">
      <BrandRing />
      <BrandLockup />
    </div>
  );
}

// Both pages fade at once, starting on the tap; the 8px drop keeps their titles from lining up.
// The drop moves `top`, not a transform: a transform would pin a page's fixed bars and sheets to the page while it runs.
const PAGE_FADE: Transition = { duration: 0.2, ease: [0.25, 0.1, 0.25, 1] };
const PAGE: Variants = {
  enter: (still: boolean) => (still ? { opacity: 1, top: 0 } : { opacity: 0, top: 8 }),
  shown: { opacity: 1, top: 0, transition: PAGE_FADE },
  leave: (still: boolean) => ({ opacity: 0, transition: still ? { duration: 0 } : PAGE_FADE }),
};

// The leaving page lies over the new one while it fades: inert, so taps and screen readers reach the new one.
function Page({ still, children }: { still: boolean; children: React.ReactNode }) {
  const present = useIsPresent();
  return (
    <m.div
      className="page"
      inert={!present}
      custom={still}
      variants={PAGE}
      initial="enter"
      animate="shown"
      exit="leave"
    >
      {children}
    </m.div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const { capabilities } = useMachines();
  const nav = navFor(capabilities);
  const [more, setMore] = useState(false);

  const sidebar = useSidebar();
  const aside = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const navigationType = useNavigationType();

  // A replace keeps the page key, so swapping /profiles/new for /profiles/<id> doesn't remount the editor.
  // Back and forward (popstate) stay still, as native back does: a new `backs` drops every leaving page at once.
  // The scroll is read here, before the commit: by the scroll reset below, the leaving page is out of flow and the scroll clamped.
  const [seen, setSeen] = useState({ pathname, page: 0, backs: 0, leftAt: 0 });
  if (seen.pathname !== pathname) {
    setSeen({
      pathname,
      page: navigationType === 'REPLACE' ? seen.page : seen.page + 1,
      backs: navigationType === 'POP' ? seen.backs + 1 : seen.backs,
      leftAt: window.scrollY,
    });
  }
  const page = seen.page;

  const still = Boolean(useReducedMotion());
  const leftScroll: CSSProperties & Record<'--left-scroll', string> = {
    '--left-scroll': `${-seen.leftAt}px`,
  };

  // The document scrolls on a phone.
  useScrollToTop(pathname);

  return (
    <div
      className="shell"
      data-sidebar={sidebar.open ? 'open' : 'rail'}
      data-moved={sidebar.slide ? true : undefined}
      data-turned={sidebar.slide?.turned || undefined}
      style={sidebar.slide ? ({ '--slide-from': sidebar.slide.from } as CSSProperties) : undefined}
    >
      <aside className="sidebar" ref={aside}>
        <SidebarBrand />
        <SidebarNav groups={nav} rail={!sidebar.open} />
        <button
          type="button"
          className="sidebar-toggle"
          onClick={() => sidebar.toggle(slideProgress(aside.current))}
          title={sidebar.open ? undefined : 'Expand menu'}
        >
          {sidebar.open ? (
            <PanelLeftClose className="nav-icon" aria-hidden="true" />
          ) : (
            <PanelLeftOpen className="nav-icon" aria-hidden="true" />
          )}
          <span className="nav-text">{sidebar.open ? 'Collapse menu' : 'Expand menu'}</span>
        </button>
        <Settings rail={!sidebar.open} />
        {sidebar.open ? null : <RailLabel sidebar={aside} />}
      </aside>

      <header className="topbar">
        <BrandLockup />
      </header>

      {/* The leaving page is lifted by the scroll it had, so it fades where it was on screen while the new page starts at the top. */}
      <main className="main" style={leftScroll}>
        {/* The old page is held in place over the new one and fades as it arrives. */}
        <PageErrorBoundary>
          {/* Navigations are transitions, so this holds the current page while the next one's code loads; the fallback is for a page opened directly. */}
          <Suspense fallback={<Skeleton label="Loading page" className="card" />}>
            <AnimatePresence key={seen.backs} mode="popLayout" initial={false}>
              <Page key={page} still={still}>
                {children}
              </Page>
            </AnimatePresence>
          </Suspense>
        </PageErrorBoundary>
      </main>

      <TabBar moreOpen={more} onMore={() => setMore(true)} />
      {more ? <MoreSheet groups={nav} onClose={() => setMore(false)} /> : null}
    </div>
  );
}

// The page's ground, then for a signed-in user the shell with placeholder bars. One element across both waits, so the delay runs from load.
export function Loading({ shell }: { shell: boolean }) {
  const late = useDelayPassed();
  if (!late || !shell) return <div className="boot" aria-busy="true" />;

  // The smallest nav, so a richer bench only adds rows when it lands.
  const groups = navFor(NO_MACHINE_CAPABILITIES);
  return (
    <div
      className="shell shell-loading"
      data-sidebar={sidebarStartsOpen() ? 'open' : 'rail'}
      aria-busy="true"
    >
      <span className="sr-only" role="status">
        Loading
      </span>
      <aside className="sidebar">
        <SidebarBrand />
        <div className="nav" aria-hidden="true">
          {groups.map((g) => (
            <div className="nav-group" key={g.section}>
              <span className="skel skel-label" />
              {g.links.map((l) => (
                <span className="skel skel-link" key={l.to} />
              ))}
            </div>
          ))}
        </div>
        <div className="sidebar-foot" aria-hidden="true">
          <span className="skel skel-account" />
        </div>
      </aside>

      <header className="topbar">
        <BrandLockup />
      </header>

      <main className="main" aria-hidden="true">
        <div className="page-head">
          <span className="skel skel-title" />
          <span className="skel skel-line" />
        </div>
        <span className="skel skel-card" />
      </main>

      <div className="tabbar" aria-hidden="true">
        <span className="tabbar-pill">
          {[0, 1, 2, 3].map((i) => (
            <span className="tab" key={i}>
              <span className="skel skel-dot" />
            </span>
          ))}
        </span>
        <span className="tab-log" />
      </div>
    </div>
  );
}

export default function App() {
  const { user, ready, signedIn } = useAuth();
  const { capabilities, ready: benchReady } = useMachines();
  const location = useLocation();
  const { pathname } = location;
  usePageTitle(pathname, user != null);

  // Readable before sign-in, during first-run onboarding, and while auth is still loading.
  if (pathname === '/privacy') return <Privacy />;
  if (pathname === '/terms') return <Terms />;

  if (!ready || (user && !benchReady)) {
    return <Loading shell={signedIn} />;
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/sign-in" element={<AuthPage mode="login" />} />
        <Route path="/sign-up" element={<AuthPage mode="signup" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }

  // First run: nothing else until getting started is finished or skipped.
  if (user.onboardedAt == null && pathname !== '/getting-started') {
    return <Navigate to="/getting-started" replace />;
  }

  return (
    <Shell>
      {/* Its own location, so the page that is fading out keeps drawing itself, not the new route. */}
      <Routes location={location}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/getting-started" element={<GettingStarted />} />
        <Route path="/shots" element={<Shots />} />
        <Route path="/shots/:id" element={<ShotDetail />} />
        <Route path="/shots/:id/edit" element={<EditShot />} />
        <Route path="/log" element={<LogShot />} />
        <Route path="/coffees" element={<Coffees />} />
        <Route path="/coffees/:id" element={<CoffeeDetail />} />
        <Route path="/explore" element={<Explore />} />
        <Route path="/grinders" element={<Grinders />} />
        <Route path="/machines" element={<Machines />} />
        {capabilities.profiling !== 'none' ? (
          <>
            <Route path="/profiles" element={<Profiles />} />
            <Route path="/profiles/new" element={<ProfileEditor />} />
            <Route path="/profiles/:id" element={<ProfileEditor />} />
          </>
        ) : null}
        {capabilities.cloud === 'fellow' ? <Route path="/fellow" element={<Fellow />} /> : null}
        <Route path="/account" element={<Account />} />
        <Route path="/changelog" element={<Changelog />} />
        <Route path="/about" element={<About />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
