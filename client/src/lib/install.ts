export type InstallGuide = 'ios' | 'android' | 'mac-safari';

interface Device {
  userAgent: string;
  maxTouchPoints: number;
}

// How to install by hand, or null where that isn't known. Desktop Chrome and Edge are left out: they make an offer instead.
export function installGuide({ userAgent: ua, maxTouchPoints }: Device): InstallGuide | null {
  // iPadOS Safari calls itself a Mac; no Mac has a touch screen.
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  // In-app browsers leave Safari out of their name, except Google's app (GSA).
  if (ios) return /Safari\//.test(ua) && !/GSA\//.test(ua) ? 'ios' : null;
  if (/Android/.test(ua)) {
    return /(Chrome|Firefox)\//.test(ua) && !/; wv\)|FBAN|FBAV|Instagram/.test(ua)
      ? 'android'
      : null;
  }
  // Add to Dock came with Safari 17. Chrome's name has Safari in it, but no Version.
  const safari = /Macintosh.* Version\/(\d+).* Safari\//.exec(ua);
  return safari && Number(safari[1]) >= 17 ? 'mac-safari' : null;
}

const INSTALLED_KEY = 'brewlab.installed';

interface InstallState {
  // The browser's offer to install, good for one use.
  offer: BeforeInstallPromptEvent | null;
  installed: boolean;
}

function storedInstalled(): boolean {
  try {
    return localStorage.getItem(INSTALLED_KEY) != null;
  } catch {
    // Private mode: known only until the page reloads.
    return false;
  }
}

let state: InstallState = { offer: null, installed: storedInstalled() };
// The browser's dialog is open, or on its way.
let prompting = false;
const listeners = new Set<() => void>();

function update(next: InstallState) {
  state = next;
  listeners.forEach((notify) => notify());
}

function rememberInstalled(installed: boolean) {
  try {
    if (installed) localStorage.setItem(INSTALLED_KEY, '1');
    else localStorage.removeItem(INSTALLED_KEY);
  } catch {
    // Private mode, as above.
  }
}

// On import, not in an effect: the browser can make its offer before React mounts.
window.addEventListener('beforeinstallprompt', (e) => {
  // Held for the Install button, in place of the browser's own banner.
  e.preventDefault();
  prompting = false;
  // Never offered while installed, so an app remembered here has since been removed.
  rememberInstalled(false);
  update({ offer: e, installed: false });
});
window.addEventListener('appinstalled', () => {
  rememberInstalled(true);
  update({ offer: null, installed: true });
});

export const installState = () => state;

export function subscribeToInstall(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}

// Opens the browser's install dialog. MUST be called from a press. False when there was none to open.
export async function promptInstall(): Promise<boolean> {
  // A second press, as in a double tap, is for the dialog already opening.
  if (prompting) return true;
  const { offer } = state;
  if (!offer) return false;
  prompting = true;
  update({ ...state, offer: null });
  try {
    await offer.prompt();
    return true;
  } catch {
    // Refused, as when the offer has gone stale. The caller says what to do instead.
    return false;
  } finally {
    prompting = false;
  }
}
