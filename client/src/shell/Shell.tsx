import { Suspense, useRef, useState, type CSSProperties } from 'react';
import { Link, useLocation, useNavigationType } from 'react-router-dom';
import { AnimatePresence, useReducedMotion } from 'motion/react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useMachines } from '../lib/machines';
import { slideProgress, useSidebar } from '../hooks/useSidebar';
import { useScrollToTop } from '../hooks/useScrollToTop';
import { useStandalone } from '../hooks/useStandalone';
import BrandLockup from '../components/BrandLockup';
import RailLabel from '../components/RailLabel';
import PageErrorBoundary from '../components/PageErrorBoundary';
import { PageFallback } from '../pages/PageSkeleton';
import { navFor } from './navLinks';
import { SidebarBrand, SidebarNav } from './Sidebar';
import AccountSettings from './AccountSettings';
import TabBar, { LogShotLink } from './TabBar';
import TopMenu from './TopMenu';
import MoreSheet from './MoreSheet';
import Page from './Page';

export default function Shell({ children }: { children: React.ReactNode }) {
  const { capabilities } = useMachines();
  const nav = navFor(capabilities);
  const [more, setMore] = useState(false);
  const standalone = useStandalone();

  const sidebar = useSidebar();
  const aside = useRef<HTMLElement>(null);
  const header = useRef<HTMLElement>(null);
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
        <AccountSettings rail={!sidebar.open} />
        {sidebar.open ? null : <RailLabel sidebar={aside} />}
      </aside>

      <header className="topbar" ref={header}>
        <Link to="/" className="brand-link">
          <BrandLockup />
        </Link>
        {/* Installed, the app has the tab bar and no browser bar to share the screen with. */}
        {standalone ? null : <TopMenu groups={nav} header={header} />}
      </header>

      {/* The leaving page is lifted by the scroll it had, so it fades where it was on screen while the new page starts at the top. */}
      <main className="main" style={leftScroll}>
        {/* The old page is held in place over the new one and fades as it arrives. */}
        <PageErrorBoundary>
          {/* Navigations are transitions, so this holds the current page while the next one's code loads; the fallback is for a page opened directly. */}
          <Suspense fallback={<PageFallback pathname={pathname} />}>
            <AnimatePresence key={seen.backs} mode="popLayout" initial={false}>
              <Page key={page} still={still}>
                {children}
              </Page>
            </AnimatePresence>
          </Suspense>
        </PageErrorBoundary>
      </main>

      {standalone ? (
        <>
          <TabBar moreOpen={more} onMore={() => setMore(true)} />
          {more ? <MoreSheet groups={nav} onClose={() => setMore(false)} /> : null}
        </>
      ) : (
        <div className="tabbar">
          <LogShotLink />
        </div>
      )}
    </div>
  );
}
