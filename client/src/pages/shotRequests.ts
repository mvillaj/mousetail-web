import type { Shot } from '@brewlab/shared';
import { prefetch } from '../lib/api';

// Separate from the page so the shot log can prefetch without importing it.
export const shotRequest = (id: string) => `/shots/${encodeURIComponent(id)}`;

// Ahead of a likely click: the shot, and its cup photo so it isn't still arriving when the page draws.
export function prefetchShot(shot: Pick<Shot, 'id' | 'photoUrl'>) {
  prefetch([shotRequest(shot.id)]);
  if (shot.photoUrl) new Image().src = shot.photoUrl;
}
