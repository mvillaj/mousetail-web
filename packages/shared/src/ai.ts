// Generation uses these simplified schemas; output MUST still pass the storage schemas before use.

import { z } from 'zod';
import { TRANSITIONS, type Es1Profile } from './es1.ts';
import type { BaselineShot } from './baseline.ts';
import { fToC } from './temp.ts';

export const PROCESS_VALUES = [
  'washed',
  'natural',
  'honey',
  'anaerobic',
  'experimental',
  'other',
] as const;

export const ROAST_VALUES = ['light', 'medium-light', 'medium', 'medium-dark', 'dark'] as const;

// Everything but the two headline fields is nullable: many bags don't say.
export const coffeeExtractionSchema = z.object({
  name: z.string(),
  roaster: z.string(),
  origin: z.string().nullable(),
  region: z.string().nullable(),
  producer: z.string().nullable(),
  varietal: z.string().nullable(),
  process: z.enum(PROCESS_VALUES).nullable(),
  roastLevel: z.enum(ROAST_VALUES).nullable(),
  altitudeMasl: z.number().nullable(),
  tastingNotes: z.array(z.string()),
  // Fields the text did not cover, so the UI can say so rather than imply certainty.
  notFound: z.array(z.string()),
  // Fields filled from world knowledge rather than the text, so the user can check them.
  derived: z.array(z.string()),
});

export type CoffeeExtraction = z.infer<typeof coffeeExtractionSchema>;

// What a suggestion aims to bring out. The model picks one unless the person asks for one.
export const FLAVOR_GOALS = ['clarity', 'sweetness', 'body'] as const;
export type FlavorGoal = (typeof FLAVOR_GOALS)[number];

export const shotTargetsSchema = z.object({
  brewTempF: z.number(),
  ratio: z.number(),
  preInfusionS: z.number().nullable(),
  preInfusionBar: z.number().nullable(),
  fillFlowMlS: z.number().nullable(),
  infusion: z.array(z.object({ durationS: z.number(), pressureBar: z.number() })),
  rampDown: z.boolean(),
  rampEndBar: z.number().nullable(),
  transition: z.enum(TRANSITIONS),
  decliningTemp: z.boolean(),
});

// The model returns the baseline with its changes; `applyTargets` clamps so the shot stays near it.
export const profileSuggestionSchema = z.object({
  flavorGoal: z.enum(FLAVOR_GOALS),
  description: z.string(),
  shot: shotTargetsSchema,
  // Why this shape, in the user's terms. Shown above the curve.
  rationale: z.string(),
});

export type ProfileSuggestion = z.infer<typeof profileSuggestionSchema>;

export const suggestProfileRequestSchema = z.object({
  goal: z.enum(FLAVOR_GOALS).optional(),
});

export interface SuggestedProfile {
  profile: Es1Profile;
  rationale: string;
  coffeeName: string;
  flavorGoal: FlavorGoal;
  // What changed from the rules' baseline, in plain words.
  changes: string[];
}

export interface AiStatus {
  enabled: boolean;
  // Shown next to the disabled controls so the reason is never a mystery.
  reason?: string;
}

// Pure so determinism and machine limits are testable without a model.
export function shotToProfile(
  shot: BaselineShot,
  description: string,
  coffeeName: string,
  stageId: (i: number) => string,
): Es1Profile {
  return {
    id: 'suggested',
    name: profileNameFor(coffeeName, shot.shape),
    description,
    doseG: shot.doseG,
    ratio: shot.ratio,
    // A whole °F rarely lands on a clean °C; real profiles read 93.88, not 94.
    brewTempC: fToC(shot.brewTempF),
    transition: shot.transition,
    decliningTemp: shot.decliningTemp,
    stages: shot.stages.map((st, i) => ({ ...st, id: stageId(i) })),
  };
}

// Profile names stop at 50 characters, coffee names at 120.
export const PROFILE_NAME_MAX = 50;

// Fits a name to the profile limit: the base is cut, never the suffix.
// Plain ASCII dots, not …: the ES1 draws characters it lacks as a box.
export function fitProfileName(base: string, suffix: string): string {
  const room = PROFILE_NAME_MAX - suffix.length;
  const name = base.trim().replace(/\s+/g, ' ');
  const fitted = name.length <= room ? name : `${name.slice(0, room - 3).trimEnd()}...`;
  return fitted + suffix;
}

const nameKey = (name: string) => name.trim().toLowerCase();

// Case doesn't count: Fellow's API takes "Medium Roast" beside its own "Medium roast", and nobody can tell them apart.
export const sameProfileName = (a: string, b: string) => nameKey(a) === nameKey(b);

// The base name, or Fellow's way out of a clash: "X copy", then "X copy 2", "X copy 3"…
export function uniqueProfileName(base: string, taken: Iterable<string>): string {
  const names = new Set([...taken].map(nameKey));
  // A free name is kept as given, so an import matches what the machine shows.
  const plain = base.trim();
  if (!names.has(nameKey(plain))) return plain;
  for (let n = 1; ; n++) {
    const candidate = fitProfileName(base, n === 1 ? ' copy' : ` copy ${n}`);
    if (!names.has(nameKey(candidate))) return candidate;
  }
}

// Named for the bag and the curve's shape. A plain dash, not ·, for the same reason.
export function profileNameFor(coffeeName: string, shape: string): string {
  return fitProfileName(coffeeName, ` - ${shape}`);
}

// Shared: the server decides whether to fetch, the form whether the paste is the coffee's link.
export function asUrl(input: string): string | null {
  const trimmed = input.trim();
  if (/\s/.test(trimmed)) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    new URL(trimmed);
    return trimmed;
  } catch {
    return null;
  }
}
