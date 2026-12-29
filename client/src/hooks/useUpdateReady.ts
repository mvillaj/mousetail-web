import { useSyncExternalStore } from 'react';
import { subscribeToUpdateReady, updateReady } from '../lib/appUpdate';

export const useUpdateReady = () => useSyncExternalStore(subscribeToUpdateReady, updateReady);
