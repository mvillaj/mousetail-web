import { useSyncExternalStore } from 'react';
import { scaleState, subscribeToScale, type ScaleState } from '../lib/scale';

// Readings come about ten times a second, so pick only what the component shows.
export function useScale<T>(pick: (state: ScaleState) => T): T {
  return useSyncExternalStore(subscribeToScale, () => pick(scaleState()));
}
