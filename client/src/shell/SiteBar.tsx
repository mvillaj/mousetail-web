import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import BrandLockup from '../components/BrandLockup';
import { ArrowRight } from '../components/NavIcons';

// The bar over the pages a visitor sees before signing in. One component and one inset for all of
// them, so the logo and links hold still from the landing page to Explore and back.
export default function SiteBar() {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <header className="site-bar">
      <Link to="/" aria-label="Mousetail home">
        <BrandLockup />
      </Link>
      <nav className="site-bar-links" aria-label="Site">
        <NavLink to="/explore">Explore</NavLink>
        <span className="site-bar-divider" aria-hidden="true" />
        <Link
          to="/sign-in"
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          // Keyboard focus only, so a click doesn't hold the arrow out.
          onFocus={(e) => setFocused(e.currentTarget.matches(':focus-visible'))}
          onBlur={() => setFocused(false)}
        >
          Sign in
          <ArrowRight className="site-bar-arrow" animate={hovered || focused} />
        </Link>
      </nav>
    </header>
  );
}
