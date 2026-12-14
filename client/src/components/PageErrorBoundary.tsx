import { Component, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { retryFailedPages } from '../lib/lazyPage';
import { Banner } from './ui';

interface Props {
  // Outside the shell there is no .main to pad the notice.
  standalone?: boolean;
  children: ReactNode;
}

// Pages load their code on first visit. A failed download (offline, or a deploy removed the old file) or a page that
// throws would otherwise unmount the whole app. Leaving the page clears the notice. React still logs the error.
export default function PageErrorBoundary({ standalone = false, children }: Props) {
  const { pathname } = useLocation();
  return (
    <Boundary resetKey={pathname} standalone={standalone}>
      {children}
    </Boundary>
  );
}

interface BoundaryProps extends Props {
  resetKey: string;
}

interface State {
  error: unknown;
  resetKey: string;
}

class Boundary extends Component<BoundaryProps, State> {
  state: State = { error: null, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error };
  }

  static getDerivedStateFromProps(props: BoundaryProps, state: State): Partial<State> | null {
    if (props.resetKey === state.resetKey) return null;
    // Before the next page renders, so a page that failed to download tries again. Safe to repeat.
    if (state.error != null) retryFailedPages();
    return { error: null, resetKey: props.resetKey };
  }

  render() {
    if (this.state.error == null) return this.props.children;
    const notice = (
      <div role="alert">
        <Banner kind="bad" icon={RefreshCw}>
          <span>
            {isFailedDownload(this.state.error)
              ? "This page didn't load. Check your connection, then reload."
              : 'Something went wrong on this page. Reload to try again.'}
          </span>
          <button className="btn btn-sm" type="button" onClick={() => window.location.reload()}>
            Reload
          </button>
        </Banner>
      </div>
    );
    return this.props.standalone ? <main className="main">{notice}</main> : notice;
  }
}

// Chrome, Firefox and Safari each word a failed import() differently.
const FAILED_DOWNLOAD =
  /dynamically imported module|Importing a module script failed|error loading dynamically/i;

function isFailedDownload(error: unknown): boolean {
  return error instanceof TypeError && FAILED_DOWNLOAD.test(error.message);
}
