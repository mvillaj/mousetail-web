import { useEffect } from 'react';
import { useIsPresent } from 'motion/react';
import { holdUnsaved, isDiscarding } from '../lib/unsaved';

// BrowserRouter has no blocker, so links are caught at the document and popstate by a listener added before the router's. navigate() calls are not caught.
export function useLeaveGuard(active: boolean, message: string) {
  // A form playing its exit, as the shot form does once logged, has been left already; it MUST NOT ask again.
  const present = useIsPresent();
  const guarding = active && present;
  useEffect(() => {
    if (!guarding) return;
    const releaseUnsaved = holdUnsaved();

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDiscarding()) return;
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
      releaseUnsaved();
      if (historyGuard === guard) historyGuard = null;
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [guarding, message]);
}

interface HistoryGuard {
  message: string;
  // The router's number for the guarded page's history entry.
  here: number | null;
}

let historyGuard: HistoryGuard | null = null;
let restoring = false;

// popstate fires after the address moved, so declining moves it back by state.idx (else one step), unseen by the router.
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
