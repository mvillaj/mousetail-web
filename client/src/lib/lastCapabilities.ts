import { NO_MACHINE_CAPABILITIES, type MachineCapabilities } from '@brewlab/shared';

const KEY = 'brewlab.capabilities';

// What `accountId`'s default machine could do when it was last known here, so a reload draws the same
// menu before the bench arrives. Another account's are never given. Only the menu may use it: the
// bench may have changed on another device, and it grants nothing.
export function lastCapabilities(accountId: string | null): MachineCapabilities {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (typeof saved !== 'object' || saved === null) return NO_MACHINE_CAPABILITIES;
    if (!accountId || !('accountId' in saved) || saved.accountId !== accountId) {
      return NO_MACHINE_CAPABILITIES;
    }
    return {
      profiling: 'profiling' in saved && saved.profiling === 'pressure' ? 'pressure' : 'none',
      cloud: 'cloud' in saved && saved.cloud === 'fellow' ? 'fellow' : null,
    };
  } catch {
    return NO_MACHINE_CAPABILITIES;
  }
}

export function rememberCapabilities(accountId: string | null, capabilities: MachineCapabilities) {
  if (!accountId) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ accountId, ...capabilities }));
  } catch {
    // Private mode or blocked storage: the menu gains its rows once the bench arrives.
  }
}

// On sign-out.
export function forgetCapabilities() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Blocked storage never held any.
  }
}
