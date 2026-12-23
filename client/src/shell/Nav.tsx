import { useState, type RefObject } from 'react';
import { NavLink, matchPath } from 'react-router-dom';
import { opensHere, type NavLinkDef, type navFor } from './navLinks';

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

export default function Nav({
  groups,
  rail = false,
  short = false,
  from,
  going,
  onGo,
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
  ref?: RefObject<HTMLElement | null>;
}) {
  return (
    <nav className="nav" aria-label="Main" ref={ref}>
      {groups.map((group) => (
        <div className="nav-group" key={group.section}>
          <div className="nav-label">{group.section}</div>
          {group.links.map((l) => (
            <NavItem
              key={l.to}
              link={l}
              rail={rail}
              short={short}
              from={from}
              going={going}
              onGo={onGo}
            />
          ))}
        </div>
      ))}
    </nav>
  );
}
