// Generation uses these simplified schemas; output MUST still pass the storage schemas before use.

import { z } from 'zod';
import type { Es1Profile } from './es1.ts';
import { applyNudge, type BaselineShot } from './baseline.ts';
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

// The model only nudges and explains; `baselineFor` designs the shot so it stays deterministic.
export const profileSuggestionSchema = z.object({
  description: z.string(),
  // Whole degrees Fahrenheit added to the baseline, the way the machine shows them.
  tempNudgeF: z.number(),
  ratioNudge: z.number(),
  // Why this shape, in the user's terms. Shown above the curve.
  rationale: z.string(),
});

export type ProfileSuggestion = z.infer<typeof profileSuggestionSchema>;

export interface AiStatus {
  enabled: boolean;
  // Shown next to the disabled controls so the reason is never a mystery.
  reason?: string;
}

// Pure so determinism and machine limits are testable without a model.
export function suggestionToProfile(
  base: BaselineShot,
  s: ProfileSuggestion,
  coffeeName: string,
  stageId: (i: number) => string,
): Es1Profile {
  const shot = applyNudge(base, { tempF: s.tempNudgeF, ratio: s.ratioNudge });
  return {
    id: 'suggested',
    name: profileNameFor(coffeeName, base.shape),
    description: s.description,
    doseG: shot.doseG,
    ratio: shot.ratio,
    // A whole °F rarely lands on a clean °C; real profiles read 93.88, not 94.
    brewTempC: fToC(shot.brewTempF),
    stages: shot.stages.map((st, i) => ({ ...st, id: stageId(i) })),
  };
}

// Profile names stop at 50 characters, coffee names at 120.
const PROFILE_NAME_MAX = 50;

// Named for the bag and the curve's shape; a long coffee name is cut, never the shape.
export function profileNameFor(coffeeName: string, shape: string): string {
  const suffix = ` · ${shape}`;
  const room = PROFILE_NAME_MAX - suffix.length;
  const name = coffeeName.trim().replace(/\s+/g, ' ');
  const fitted = name.length <= room ? name : `${name.slice(0, room - 1).trimEnd()}…`;
  return fitted + suffix;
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
