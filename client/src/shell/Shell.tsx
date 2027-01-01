import { Suspense, useRef, useState, type CSSProperties } from 'react';
import { Link, useLocation, useNavigationType } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { lastCapabilities } from '../lib/lastCapabilities';
import { useAuth } from '../lib/auth';
import { useMachines } from '../lib/machines';
import { slideProgress, useSidebar } from '../hooks/useSidebar';
import { useScrollToTop } from '../hooks/useScrollToTop';
import { useInstall } from '../hooks/useInstall';
import { useWhatsNew } from '../hooks/useWhatsNew';
import { useStandalone } from '../hooks/useStandalone';
import BrandLockup from '../components/BrandLockup';
import InstallDialog from '../components/InstallDialog';
import RailLabel from '../components/RailLabel';
import WhatsNewDialog from '../components/WhatsNewDialog';
import PageErrorBoundary from '../components/PageErrorBoundary';
import { PageFallback } from '../pages/PageSkeleton';
import { navFor, type WhatsNewEntry } from './navLinks';
import { SidebarBrand, SidebarNav } from './Sidebar';
import AccountSettings from './AccountSettings';
import TabBar from './TabBar';
import TopMenu from './TopMenu';
import MoreSheet from './MoreSheet';

// `pending` while sign-in and the bench load. The same shell stays up through it, so nothing remounts.
export default function Shell({
  pending = false,
  children,
}: {
  pending?: boolean;
  children: React.ReactNode;
}) {
  const { capabilities } = useMachines();
  const { accountId } = useAuth();
  const nav = navFor(pending ? lastCapabilities(accountId) : capabilities);
  const [more, setMore] = useState(false);
  const standalone = useStandalone();
  const { canInstall, install, shownGuide, closeGuide } = useInstall();
  const news = useWhatsNew();
  const whatsNew: WhatsNewEntry | undefined = news.latest && {
    unseen: news.unseen,
    open: news.show,
  };
  const moreButton = useRef<HTMLButtonElement>(null);

  const sidebar = useSidebar();
  const aside = useRef<HTMLElement>(null);
  const header = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const navigationType = useNavigationType();

  // A replace keeps the page key, so swapping /profiles/new for /profiles/<id> doesn't remount the editor.
  // Launch has nothing to fade from, and back and forward (popstate) stay still, as native back does.
  const [seen, setSeen] = useState({ pathname, page: 0, arriving: false });
  if (seen.pathname !== pathname) {
    setSeen(
      navigationType === 'REPLACE'
        ? { ...seen, pathname }
        : { pathname, page: seen.page + 1, arriving: navigationType === 'PUSH' },
    );
  }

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
        <SidebarNav
          groups={nav}
          rail={!sidebar.open}
          whatsNew={whatsNew}
          onInstall={canInstall ? install : undefined}
        />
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
        {standalone ? null : (
          <TopMenu
            groups={nav}
            header={header}
            whatsNew={whatsNew}
            onInstall={canInstall ? install : undefined}
          />
        )}
      </header>

      <main className="main">
        <PageErrorBoundary>
          {/* Navigations are transitions, so this holds the current page while the next one's code loads; the fallback is for a page opened directly. */}
          <Suspense fallback={<PageFallback pathname={pathname} />}>
            {/* A new key drops the old page at once; only the new one fades. */}
            <div key={seen.page} className="page" data-arriving={seen.arriving || undefined}>
              {children}
            </div>
          </Suspense>
        </PageErrorBoundary>
      </main>

      {standalone ? (
        <>
          <TabBar
            moreOpen={more}
            onMore={() => setMore(true)}
            unread={news.unseen}
            moreRef={moreButton}
          />
          {more ? (
            <MoreSheet
              groups={nav}
              whatsNew={
                whatsNew && {
                  ...whatsNew,
                  // Its row leaves with the sheet, so the dialog MUST have the button to give focus back to.
                  open: () => {
                    moreButton.current?.focus();
                    whatsNew.open();
                  },
                }
              }
              onClose={() => setMore(false)}
            />
          ) : null}
        </>
      ) : null}

      <AnimatePresence>
        {shownGuide ? <InstallDialog guide={shownGuide} onClose={closeGuide} /> : null}
      </AnimatePresence>
      <AnimatePresence>
        {news.latest && news.open ? (
          <WhatsNewDialog announcement={news.latest} onClose={news.close} />
        ) : null}
      </AnimatePresence>
    </div>
  );
}
