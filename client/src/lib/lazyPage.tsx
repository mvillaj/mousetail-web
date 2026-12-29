import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { openInNewBuild, trackOpening } from './appUpdate';

// Pages whose download failed, each with a way to start a fresh attempt.
const failed = new Set<() => void>();

// React.lazy keeps a failed import for good, so the page would stay broken until a reload.
// A failure is only renewed by retryFailedPages: renewing at once would re-render into a new download, fail, and loop.
export function lazyPage<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let current: LazyExoticComponent<ComponentType<P>>;
  // A download started by preload, for the page's first draw to take up.
  let ahead: Promise<{ default: ComponentType<P> }> | null = null;
  const attempt = () =>
    lazy(() => {
      const stillOpening = trackOpening();
      const download = ahead ?? load();
      ahead = null;
      return download.catch(async (error: unknown) => {
        failed.add(() => {
          current = attempt();
        });
        // Never resolves: the last page stays up until the new build replaces it.
        if (await openInNewBuild(stillOpening)) return new Promise<never>(() => {});
        throw error;
      });
    });
  current = attempt();

  return Object.assign(
    function LazyPage(props: P) {
      const Page = current;
      return <Page {...props} />;
    },
    {
      // Starts the download before the page is first drawn. The first draw takes up this download,
      // so a failure reaches it and shows as any failed download does. Until then it is held, not
      // reported as unhandled.
      preload: () => {
        ahead ??= load();
        ahead.catch(() => {});
      },
    },
  );
}

// PageErrorBoundary calls this as the reader leaves a broken page, so the next visit downloads again.
export function retryFailedPages() {
  for (const renew of failed) renew();
  failed.clear();
}
