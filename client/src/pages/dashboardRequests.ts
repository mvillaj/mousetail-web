// Separate from the page so AuthProvider can prefetch without importing it.
export const DASHBOARD = {
  shots: '/shots?limit=200',
  stats: '/shots/meta/stats',
  coffees: '/coffees',
  grinders: '/grinders',
  profiles: '/profiles',
} as const;

export const DASHBOARD_REQUESTS = Object.values(DASHBOARD);
