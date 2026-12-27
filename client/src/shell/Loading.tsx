import { NO_MACHINE_CAPABILITIES } from '@brewlab/shared';
import { useLocation } from 'react-router-dom';
import { usePlaceholderShown } from '../hooks/useDelayPassed';
import { sidebarStartsOpen } from '../hooks/useSidebar';
import { isStandalone } from '../hooks/useStandalone';
import BrandLockup from '../components/BrandLockup';
import { PageSkeleton } from '../pages/PageSkeleton';
import { navFor } from './navLinks';
import { SidebarBrand } from './Sidebar';

// The page's ground, then for a signed-in user the shell around the page's own placeholders. One element
// across both waits, so the delay runs from load.
export default function Loading({ shell }: { shell: boolean }) {
  const { pathname } = useLocation();
  // The bare ground is no placeholder to take over from; the shell's is.
  const late = usePlaceholderShown({ drawn: shell });
  if (!late || !shell) return <div className="boot" aria-busy="true" />;

  // The smallest nav, so a richer bench only adds rows when it lands.
  const groups = navFor(NO_MACHINE_CAPABILITIES);
  const standalone = isStandalone();
  return (
    <div
      className="shell shell-loading"
      data-sidebar={sidebarStartsOpen() ? 'open' : 'rail'}
      aria-busy="true"
      data-page-loading=""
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
        {standalone ? null : <span className="skel skel-menu" aria-hidden="true" />}
      </header>

      <main className="main" aria-hidden="true" inert>
        <PageSkeleton pathname={pathname} />
      </main>

      {standalone ? (
        <div className="tabbar" data-home={pathname === '/' || undefined} aria-hidden="true">
          <span className="tabbar-pill">
            {[0, 1, 2, 3].map((i) => (
              <span className="tab" key={i}>
                <span className="skel skel-dot" />
              </span>
            ))}
          </span>
          <span className="tab-log" />
        </div>
      ) : null}
    </div>
  );
}
