// Kept apart from the schemas built on them: the client imports these, and MUST NOT pull in zod.

export const PROCESS_VALUES = [
  'washed',
  'natural',
  'honey',
  'anaerobic',
  'experimental',
  'other',
] as const;

export const ROAST_VALUES = ['light', 'medium-light', 'medium', 'medium-dark', 'dark'] as const;

// What a suggestion aims to bring out. The model picks one unless the person asks for one.
export const FLAVOR_GOALS = ['clarity', 'sweetness', 'body'] as const;
export type FlavorGoal = (typeof FLAVOR_GOALS)[number];

export const MILK_DRINKS = ['cortado', 'flat-white', 'latte', 'cappuccino', 'other'] as const;
export const LATTE_ART_PATTERNS = ['heart', 'tulip', 'rosetta', 'swan', 'other'] as const;
export type MilkDrink = (typeof MILK_DRINKS)[number];
export type LatteArtPattern = (typeof LATTE_ART_PATTERNS)[number];

// Fellow's own notes run past 500 characters (Dark Roast is 542), so imports must fit.
export const PROFILE_DESCRIPTION_MAX = 1000;

// Fellow publishes no limit on the roaster; this is a cautious cap, well above real names.
export const PROFILE_ROASTER_MAX = 100;

export const changeKinds = ['new', 'improved', 'fixed'] as const;
