// Generation uses these simplified schemas; output MUST still pass the storage schemas before use.

import { z } from 'zod';
import { TRANSITIONS, type Es1Profile } from './es1.ts';
import type { BaselineShot } from './baseline.ts';
import { profileNameFor } from './profile-names.ts';
import { fToC } from './temp.ts';
import { FLAVOR_GOALS, PROCESS_VALUES, ROAST_VALUES, type FlavorGoal } from './values.ts';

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
  // YYYY-MM-DD. Printed on many bags, almost never on a roaster's page.
  roastDate: z.string().nullable(),
  tastingNotes: z.array(z.string()),
  // Fields the text did not cover, so the UI can say so rather than imply certainty.
  notFound: z.array(z.string()),
  // Fields filled from world knowledge rather than the text, so the user can check them.
  derived: z.array(z.string()),
});

export type CoffeeExtraction = z.infer<typeof coffeeExtractionSchema>;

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
