import { confirmDiscard, hasUnsavedWork, workInProgress } from './unsaved';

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
// Null when it can't tell: offline, too slow, or the server is restarting.
async function isAnotherBuild(shell: string, signal?: AbortSignal): Promise<boolean | null> {
  const entry = document.querySelector('script[type="module"][src]')?.getAttribute('src');
  if (!entry) return false;
  try {
    const res = await fetch(shell, { cache: 'no-store', signal });
    return res.ok ? !(await res.text()).includes(entry) : null;
  } catch {
    return null;
  }
}

// The server's shell, so a slow connection MUST NOT keep anyone waiting.
const serverHasAnotherBuild = () => isAnotherBuild('/', AbortSignal.timeout(3000));

// A new worker is waiting. `/` is the server's shell; the worker only answers it for page loads.
export async function noticeUpdate() {
  const another = await serverHasAnotherBuild();
  // Not knowing changes nothing. useUpdateChecks asks again.
  if (another !== null) setReady(another);
}

// This page's worker has moved on without it, so only a reload brings the two together again.
let reloadOwed = false;
// A new worker took over, and this page doesn't know yet whether that left it behind.
let unsure = false;

// A new worker took over and dropped the last build's files. `/index.html` is the shell it holds.
export async function moveToNewBuild(reload = reloadPage) {
  unsure = true;
  // No time limit: iOS pauses a page moments after it is left, and the answer comes once it wakes.
  const asked = Date.now();
  const another = await isAnotherBuild('/index.html');
  const slept = Date.now() - asked > 1000;
  unsure = another === null;
  if (!another) return;
  reloadOwed = true;
  setReady(true);
  // A page can wake to the answer before it is told that someone is back.
  if (slept) await new Promise((resolve) => setTimeout(resolve, 500));
  payOwedReload(reload);
}

// Never in front of someone, nor over unsaved work: it waits until the page is next hidden without any.
export function payOwedReload(reload = reloadPage) {
  if (unsure) void moveToNewBuild(reload);
  if (reloadOwed && document.visibilityState === 'hidden' && !hasUnsavedWork()) reload();
}

// From the menus. Reloads this tab only: the page comes from the server, so no other tab is disturbed.
export function updateNow(reload = reloadPage) {
  if (confirmDiscard('Update now? Anything you haven’t saved or are waiting for will be lost.')) {
    reload();
  }
}

// For a page whose files went with this build. It was being opened anyway, so it opens in the new build
// instead. False when that isn't why it failed, when a save is still on its way, or once they have moved on.
export async function openInNewBuild(
  stillOpening: () => boolean,
  reload = reloadPage,
): Promise<boolean> {
  if (!(await serverHasAnotherBuild()) || workInProgress() || !stillOpening()) return false;
  reload();
  return true;
}

// Called as a page starts to open. Says whether they are still waiting for it: at its address, with no
// dialog opened since. The menu they opened it from can be a dialog.
export function trackOpening(): () => boolean {
  const { pathname } = window.location;
  const dialogs = () => [...document.querySelectorAll('[role="dialog"]')];
  const before = dialogs();
  return () => window.location.pathname === pathname && dialogs().every((d) => before.includes(d));
}

function reloadPage() {
  window.location.reload();
}
