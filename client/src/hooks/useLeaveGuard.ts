import { useEffect } from 'react';

/**
 * Asks before leaving a page with unsaved work: on reload or closing the tab
 * (the browser's own prompt), on clicking any in-app link, and on the
 * browser's back and forward buttons. The app runs on a BrowserRouter, which
 * has no navigation blocker, so each is caught before the router sees it:
 * links at the document, history moves by a popstate listener that is added
 * when this module loads, ahead of the router's own. Listeners on the window
 * run in the order they were added, and React renders a popstate update at
 * once, so one added later would only hear of the move after the page had
 * already gone.
 *
 * Code that calls navigate() itself is not caught; in-app navigation that can
 * leave a page should be a link.
 */
export function useLeaveGuard(active: boolean, message: string) {
  useEffect(() => {
    if (!active) return;

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Older browsers still want a returnValue to show the prompt.
      e.returnValue = '';
    };

    const onClick = (e: MouseEvent) => {
      // A modified or non-primary click opens a new tab, which loses nothing.
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.('a[href]');
      if (!(link instanceof HTMLAnchorElement)) return;
      if (link.target && link.target !== '_self') return;
      if (link.origin !== window.location.origin) return;
      if (link.pathname === window.location.pathname && link.search === window.location.search)
        return;
      if (!window.confirm(message)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const guard: HistoryGuard = { message, here: historyIndex(window.history.state) };
    historyGuard = guard;
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      if (historyGuard === guard) historyGuard = null;
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [active, message]);
}

interface HistoryGuard {
  message: string;
  /** The router's number for the guarded page's history entry. */
  here: number | null;
}

let historyGuard: HistoryGuard | null = null;
let restoring = false;

// By the time popstate fires the address has already moved, so declining moves
// it back. The router numbers its entries (state.idx), which says how far;
// without that, assume one step back. The move back fires popstate too, and
// the router must not see that one either.
function onPopState(e: PopStateEvent) {
  if (restoring) {
    restoring = false;
    e.stopImmediatePropagation();
    return;
  }
  const guard = historyGuard;
  if (!guard || window.confirm(guard.message)) return;
  e.stopImmediatePropagation();
  const there = historyIndex(e.state);
  const delta = guard.here !== null && there !== null ? guard.here - there : 1;
  if (delta === 0) return;
  restoring = true;
  window.history.go(delta);
}

if (typeof window !== 'undefined') window.addEventListener('popstate', onPopState);

function historyIndex(state: unknown): number | null {
  const idx = (state as { idx?: unknown } | null)?.idx;
  return typeof idx === 'number' ? idx : null;
}
