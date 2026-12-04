import { liveFellowClient } from './live';
import type { FellowClient } from './types';

export * from './types';

// Routes go through this rather than importing the client, so the seam stays in one place.
export function getFellowClient(): FellowClient {
  return liveFellowClient;
}
