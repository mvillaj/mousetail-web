import { NO_MACHINE_CAPABILITIES } from '@brewlab/shared';
import { useDelayPassed } from '../hooks/useDelayPassed';
import { sidebarStartsOpen } from '../hooks/useSidebar';
import BrandLockup from '../components/BrandLockup';
import { navFor } from './navLinks';
import { SidebarBrand } from './Sidebar';

// The page's ground, then for a signed-in user the shell with placeholder bars. One element across both waits, so the delay runs from load.
export default function Loading({ shell }: { shell: boolean }) {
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
