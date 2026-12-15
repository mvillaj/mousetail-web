// The server's default cap on a shot list, asked for by name so the log can say when it is reached.
export const SHOT_LIST_LIMIT = 200;

// Separate from the page so AuthProvider can prefetch without importing it.
export const DASHBOARD = {
  shots: `/shots?limit=${SHOT_LIST_LIMIT}`,
  stats: '/shots/meta/stats',
  coffees: '/coffees',
  grinders: '/grinders',
  profiles: '/profiles',
} as const;

export const DASHBOARD_REQUESTS = Object.values(DASHBOARD);
