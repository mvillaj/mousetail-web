import { useState, type CSSProperties, type RefObject } from 'react';
import { NavLink, matchPath, useLocation } from 'react-router-dom';
import { useBarMinimized } from '../hooks/useBarMinimized';
import * as NavIcons from '../components/NavIcons';
import UnreadMark from '../components/UnreadMark';

const DESTINATION_TABS = [
  { to: '/', end: true, icon: NavIcons.LayoutGrid, label: 'Home' },
  { to: '/shots', end: false, icon: NavIcons.Timer, label: 'Shots' },
  { to: '/coffees', end: false, icon: NavIcons.Bean, label: 'Coffees' },
] as const;

// The installed app's phone navigation: a floating pill of destinations, with Log shot on its own beside it, under the thumb.
// It folds to icons while the page scrolls down; a tap or keyboard focus opens it again.
export default function TabBar({
  moreOpen,
  onMore,
  unread,
  moreRef,
}: {
  moreOpen: boolean;
  onMore: () => void;
  // Something behind More has not been seen.
  unread: boolean;
  moreRef: RefObject<HTMLButtonElement | null>;
}) {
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
      data-home={pathname === '/' || undefined}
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
        <button ref={moreRef} type="button" className="tab" onClick={onMore} aria-haspopup="dialog">
          <UnreadMark unread={unread}>
            <NavIcons.Menu animate={moreOpen} />
          </UnreadMark>
          <span className="tab-label">More</span>
        </button>
      </div>
      <LogShotLink />
    </nav>
  );
}

// A link, not a button, so a page guarding unsaved work can ask first.
// On /log the form's own Log shot is the one press, so the button goes quiet.
function LogShotLink() {
  return (
    <NavLink to="/log" className={({ isActive }) => `tab-log${isActive ? ' active' : ''}`}>
      {({ isActive }) => (
        <span className="tab-log-disc">
          <NavIcons.Plus animate={isActive} />
          <span className="sr-only">Log shot</span>
        </span>
      )}
    </NavLink>
  );
}
