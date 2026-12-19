import { Suspense, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import PageErrorBoundary from '../components/PageErrorBoundary';
import { useScrollToTop } from '../hooks/useScrollToTop';
import { PageFallback } from '../pages/PageSkeleton';
import SiteBar from './SiteBar';

// The frame for the pages a visitor can read before signing in. No nav: the rest of the app needs an account.
export default function PublicShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  useScrollToTop(pathname);

  return (
    <div className="public-wrap">
      <SiteBar />
      <main className="main public-main">
        <PageErrorBoundary>
          <Suspense fallback={<PageFallback pathname={pathname} />}>{children}</Suspense>
        </PageErrorBoundary>
      </main>
    </div>
  );
}
