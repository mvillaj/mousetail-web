import { Fragment, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { NavLink, matchPath } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { useActive } from '../hooks/useActive';
import { useUpdateReady } from '../hooks/useUpdateReady';
import { updateNow } from '../lib/appUpdate';
import { Megaphone, Smartphone } from '../components/NavIcons';
import UnreadMark from '../components/UnreadMark';
import { opensHere, type NavLinkDef, type WhatsNewEntry, type navFor } from './navLinks';

// The whole row, not just the 19px icon, triggers the icon's move.
function NavItem({
  link,
  rail,
  short,
  from,
  going,
  onGo,
}: {
  link: NavLinkDef;
  rail: boolean;
  short: boolean;
  from?: string;
  going?: string | null;
  onGo?: (to: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <NavLink
      to={link.to}
      end={link.end}
      title={rail ? link.label : undefined}
      className={({ isActive }) =>
        (
          from == null
            ? isActive
            : matchPath({ path: link.to, end: link.end ?? false }, from) != null
        )
          ? 'active'
          : undefined
      }
      data-going={going === link.to || undefined}
      onClick={(e) => {
        if (!opensHere(e)) return;
        // Already on its way: a second entry would need a second Back.
        if (going === link.to) e.preventDefault();
        else onGo?.(link.to);
      }}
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

function WhatsNewItem({ rail, whatsNew }: { rail: boolean; whatsNew: WhatsNewEntry }) {
  const [active, activeHandlers] = useActive();
  return (
    <button
      type="button"
      className="nav-button"
      aria-haspopup="dialog"
      onClick={whatsNew.open}
      title={rail ? 'What’s new' : undefined}
      {...activeHandlers}
    >
      <UnreadMark unread={whatsNew.unseen}>
        <Megaphone className="nav-icon" animate={active} />
      </UnreadMark>
      <span className="nav-text">What’s new</span>
    </button>
  );
}

function InstallItem({ rail, onInstall }: { rail: boolean; onInstall: () => void }) {
  const [active, activeHandlers] = useActive();
  const button = useRef<HTMLButtonElement>(null);
  // It goes once used. Focus moves to the row above first, or a keyboard would start again from the top.
  useLayoutEffect(() => {
    const el = button.current;
    return () => {
      const above = el?.previousElementSibling;
      if (document.activeElement === el && above instanceof HTMLElement) {
        above.focus({ preventScroll: true });
      }
    };
  }, []);
  return (
    <button
      ref={button}
      type="button"
      className="nav-button nav-install"
      onClick={onInstall}
      title={rail ? 'Install Mousetail' : undefined}
      {...activeHandlers}
    >
      <Smartphone className="nav-icon" animate={active} />
      <span className="nav-text">Install Mousetail</span>
    </button>
  );
}

function UpdateItem({ rail }: { rail: boolean }) {
  return (
    <button
      type="button"
      className="nav-button"
      onClick={() => updateNow()}
      title={rail ? 'Update Mousetail' : undefined}
    >
      <RefreshCw className="nav-icon" aria-hidden="true" />
      <span className="nav-text">Update Mousetail</span>
    </button>
  );
}

export default function Nav({
  groups,
  rail = false,
  short = false,
  from,
  going,
  onGo,
  whatsNew,
  onInstall,
  ref,
}: {
  groups: ReturnType<typeof navFor>;
  // Icons only: the names go in tooltips, and stay in the page unseen.
  rail?: boolean;
  short?: boolean;
  // The page to mark as current, when not the router's.
  from?: string;
  // The link tapped, until its page arrives.
  going?: string | null;
  onGo?: (to: string) => void;
  // Left out where there is nothing to announce.
  whatsNew?: WhatsNewEntry;
  // Left out where there is nothing to install.
  onInstall?: () => void;
  ref?: RefObject<HTMLElement | null>;
}) {
  const updateReady = useUpdateReady();
  return (
    <nav className="nav" aria-label="Main" ref={ref}>
      {groups.map((group) => (
        <div className="nav-group" key={group.section}>
          <div className="nav-label">{group.section}</div>
          {group.links.map((l) => (
            <Fragment key={l.to}>
              {l.to === '/changelog' && whatsNew ? (
                <WhatsNewItem rail={rail} whatsNew={whatsNew} />
              ) : null}
              <NavItem link={l} rail={rail} short={short} from={from} going={going} onGo={onGo} />
            </Fragment>
          ))}
          {group.section === 'About' && updateReady ? <UpdateItem rail={rail} /> : null}
          {group.section === 'About' && onInstall ? (
            <InstallItem rail={rail} onInstall={onInstall} />
          ) : null}
        </div>
      ))}
    </nav>
  );
}
