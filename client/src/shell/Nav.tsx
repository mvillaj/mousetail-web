import { useState, type RefObject } from 'react';
import { NavLink } from 'react-router-dom';
import type { NavLinkDef, navFor } from './navLinks';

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

export default function Nav({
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
