import { confirmDiscard, hasUnsavedWork } from './unsaved';

// Whether a build newer than the one this page runs is ready. A page can already be on the newest
// build while its worker is not: pages come from the server first, and workers wait their turn.
let ready = false;
const listeners = new Set<() => void>();

function setReady(next: boolean) {
  ready = next;
  listeners.forEach((notify) => notify());
}

export const updateReady = () => ready;

export function subscribeToUpdateReady(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}

// Every build names its entry script by its contents, so a shell without this page's is another build.
async function isAnotherBuild(shell: string): Promise<boolean> {
  const entry = document.querySelector('script[type="module"][src]')?.getAttribute('src');
  if (!entry) return false;
  try {
    const res = await fetch(shell, { cache: 'no-store' });
    return res.ok && !(await res.text()).includes(entry);
  } catch {
    // Offline: nothing to offer until the next release or page load.
    return false;
  }
}

// A new worker is waiting. `/` is the server's shell; the worker only answers it for page loads.
export async function noticeUpdate() {
  setReady(await isAnotherBuild('/'));
}

// This page's worker has moved on without it, so only a reload brings the two together again.
let reloadOwed = false;

// A new worker took over and dropped the last build's files. `/index.html` is the shell it holds.
export async function moveToNewBuild(reload = reloadPage) {
  if (!(await isAnotherBuild('/index.html'))) return;
  reloadOwed = true;
  setReady(true);
  payOwedReload(reload);
}

// Never in front of someone, nor over unsaved work: it waits until the page is next hidden without any.
export function payOwedReload(reload = reloadPage) {
  if (reloadOwed && document.visibilityState === 'hidden' && !hasUnsavedWork()) reload();
}

// From the menus. Reloads this tab only: the page comes from the server, so no other tab is disturbed.
export function updateNow(reload = reloadPage) {
  if (confirmDiscard('Update now? Anything you haven’t saved or are waiting for will be lost.')) {
    reload();
  }
}

function reloadPage() {
  window.location.reload();
}
