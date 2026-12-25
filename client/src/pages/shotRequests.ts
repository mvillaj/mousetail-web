import type { Shot } from '@brewlab/shared';
import { prefetch } from '../lib/api';
import { DASHBOARD, SHOT_LIST_LIMIT } from './dashboardRequests';

// Separate from the page so the shot log can prefetch without importing it.
export const shotRequest = (id: string) => `/shots/${encodeURIComponent(id)}`;

// Unfiltered, it asks for exactly what the dashboard does, so a visit from there draws at once.
export const shotListRequest = (coffeeId: string) =>
  coffeeId
    ? `/shots?coffeeId=${encodeURIComponent(coffeeId)}&limit=${SHOT_LIST_LIMIT}`
    : DASHBOARD.shots;

// The shot log a link came from, filter and all. Link state is untrusted: only the log's own path is
// taken from it.
export function shotLogFrom(state: unknown): string | null {
  const back = (state as { back?: unknown } | null)?.back;
  return typeof back === 'string' && /^\/shots(\?[^#]*)?$/.test(back) ? back : null;
}

// After a write, which forgets every answer: what the shot log at `address` draws from, so going back
// to it doesn't load from nothing.
export function prefetchShotLog(address: string) {
  const coffeeId = new URLSearchParams(address.split('?')[1]).get('coffee') ?? '';
  return prefetch([shotListRequest(coffeeId), DASHBOARD.coffees, DASHBOARD.stats]);
}

// Ahead of a likely click: the shot, and its cup photo so it isn't still arriving when the page draws.
export function prefetchShot(shot: Pick<Shot, 'id' | 'photoUrl'>) {
  void prefetch([shotRequest(shot.id)]);
  if (shot.photoUrl) new Image().src = shot.photoUrl;
}
