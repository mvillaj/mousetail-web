import type { Shot } from '@brewlab/shared';
import { prefetch } from '../lib/api';

// Separate from the page so the shot log can prefetch without importing it.
export const shotRequest = (id: string) => `/shots/${encodeURIComponent(id)}`;

// The shot log a link came from, filter and all. Link state is untrusted: only the log's own path is
// taken from it.
export function shotLogFrom(state: unknown): string | null {
  const back = (state as { back?: unknown } | null)?.back;
  return typeof back === 'string' && /^\/shots(\?[^#]*)?$/.test(back) ? back : null;
}

// Ahead of a likely click: the shot, and its cup photo so it isn't still arriving when the page draws.
export function prefetchShot(shot: Pick<Shot, 'id' | 'photoUrl'>) {
  prefetch([shotRequest(shot.id)]);
  if (shot.photoUrl) new Image().src = shot.photoUrl;
}
