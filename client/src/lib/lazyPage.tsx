import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

// Pages whose download failed, each with a way to start a fresh attempt.
const failed = new Set<() => void>();

// React.lazy keeps a failed import for good, so the page would stay broken until a reload.
// A failure is only renewed by retryFailedPages: renewing at once would re-render into a new download, fail, and loop.
export function lazyPage<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let current: LazyExoticComponent<ComponentType<P>>;
  const attempt = () =>
    lazy(() =>
      load().catch((error: unknown) => {
        failed.add(() => {
          current = attempt();
        });
        throw error;
      }),
    );
  current = attempt();

  return function LazyPage(props: P) {
    const Page = current;
    return <Page {...props} />;
  };
}

// PageErrorBoundary calls this as the reader leaves a broken page, so the next visit downloads again.
export function retryFailedPages() {
  for (const renew of failed) renew();
  failed.clear();
}
