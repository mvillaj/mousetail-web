import { z } from 'zod';
import { ES1_LIMITS, TRANSITIONS } from './es1.ts';
import { usernameProblem } from './identity.ts';
import { TEMP_UNITS } from './temp.ts';
import {
  LATTE_ART_PATTERNS,
  MILK_DRINKS,
  PROFILE_DESCRIPTION_MAX,
  PROFILE_ROASTER_MAX,
  SHOT_CURVE_MAX_S,
  SHOT_CURVE_STEP_S,
  changeKinds,
} from './values.ts';

const L = ES1_LIMITS;

export const grinderScaleSchema = z.object({
  kind: z.enum(['clicks', 'stepped', 'stepless']),
  min: z.number(),
  max: z.number(),
  step: z.number().positive(),
  unitLabel: z.string().min(1).max(20),
});

export const grinderCalibrationSchema = z.object({
  umPerUnit: z.number(),
  interceptUm: z.number(),
  source: z.enum(['measured', 'community', 'estimated']),
});

export const grinderInputSchema = z.object({
  builtInId: z.string().nullish(),
  name: z.string().min(1).max(80),
  burrType: z.enum(['conical', 'flat', 'ghost', 'unknown']).nullish(),
  scale: grinderScaleSchema,
  calibration: grinderCalibrationSchema,
  isDefault: z.boolean().optional(),
  notes: z.string().max(2000).nullish(),
});

export const machineCapabilitiesSchema = z.object({
  profiling: z.enum(['none', 'pressure']),
  cloud: z.enum(['fellow']).nullable(),
});

export const machineLimitsSchema = z.object({
  tempC: z.object({ min: z.number(), max: z.number() }),
  maxPressureBar: z.number().positive(),
});

export const machineInputSchema = z.object({
  builtInId: z.string().nullish(),
  name: z.string().min(1).max(80),
  capabilities: machineCapabilitiesSchema,
  limits: machineLimitsSchema,
  isDefault: z.boolean().optional(),
  notes: z.string().max(2000).nullish(),
});

// Today somewhere on Earth can be tomorrow in UTC, so allow one day ahead.
const latestToday = () => new Date(Date.now() + 86400_000).toISOString().slice(0, 10);

export const coffeeInputSchema = z.object({
  name: z.string().min(1).max(120),
  roaster: z.string().min(1).max(120),
  origin: z.string().max(120).nullish(),
  region: z.string().max(120).nullish(),
  producer: z.string().max(120).nullish(),
  varietal: z.string().max(120).nullish(),
  process: z.enum(['washed', 'natural', 'honey', 'anaerobic', 'experimental', 'other']).nullish(),
  roastLevel: z.enum(['light', 'medium-light', 'medium', 'medium-dark', 'dark']).nullish(),
  altitudeMasl: z.number().int().min(0).max(4000).nullish(),
  // Older coffees may hold a timestamp or free text, so only a date that is clearly ahead is refused.
  roastDate: z
    .string()
    .refine((s) => !/^\d{4}-\d{2}-\d{2}/.test(s) || s.slice(0, 10) <= latestToday(), {
      message: "Roast date can't be in the future",
    })
    .nullish(),
  tastingNotes: z.array(z.string().max(40)).max(12).default([]),
  url: z.string().url().max(500).nullish().or(z.literal('')),
  notes: z.string().max(4000).nullish(),
  isPublic: z.boolean().default(false),
});

// A local calendar day, no later than today anywhere on Earth. `noun` starts each message.
export const dayUpToToday = (noun: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${noun} must be a date like 2026-12-01`)
    .refine((s) => {
      // Month 13 is no date at all; Feb 31 rolls over into March.
      const d = new Date(`${s}T00:00:00Z`);
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
    }, `${noun} must be a real date`)
    .refine((s) => s <= latestToday(), `${noun} can't be in the future`);

// A spare keeps its own roast date; thawedOn takes a frozen one out.
export const newBagSchema = z
  .object({
    roastDate: dayUpToToday('Roast date').nullish(),
    spareId: z.string().min(1).max(64).nullish(),
    thawedOn: dayUpToToday('Take-out date').nullish(),
  })
  .refine((b) => !(b.spareId && b.roastDate), {
    message: 'A spare bag keeps its own roast date',
    path: ['roastDate'],
  });

export const spareBagSchema = z
  .object({
    roastDate: dayUpToToday('Roast date').nullish(),
    frozenOn: dayUpToToday('Freeze date').nullish(),
  })
  .refine((b) => !b.roastDate || !b.frozenOn || b.frozenOn >= b.roastDate, {
    message: "Freeze date can't be before the roast date",
    path: ['frozenOn'],
  });

export const freezeBagSchema = z.object({ frozenOn: dayUpToToday('Freeze date') });

export const takeOutBagSchema = z.object({ thawedOn: dayUpToToday('Take-out date') });

// A correction to one stint. A null thawedOn puts the bag back in the freezer.
export const freezerStintSchema = z
  .object({
    frozenOn: dayUpToToday('Freeze date'),
    thawedOn: dayUpToToday('Take-out date').nullable(),
  })
  .refine((s) => s.thawedOn == null || s.thawedOn >= s.frozenOn, {
    message: "Take-out date can't be before the freeze date",
    path: ['thawedOn'],
  });

export const shotInputSchema = z.object({
  coffeeId: z.string().nullish(),
  grinderId: z.string().nullish(),
  machineId: z.string().nullish(),
  profileId: z.string().nullish(),
  brewedAt: z.string().optional(),
  grindSetting: z.number().nullish(),
  doseG: z.number().min(1).max(50),
  yieldG: z.number().min(1).max(200),
  // As long as a profile may run, so a shot logged straight off one always saves.
  shotTimeS: z.number().min(1).max(L.totalDurationS.max),
  preInfusionS: z.number().min(0).max(120).nullish(),
  brewTempC: z.number().min(0).max(130).nullish(),
  peakPressureBar: z.number().min(0).max(15).nullish(),
  basket: z.string().max(60).nullish(),
  wdt: z.boolean().default(false),
  rating: z.number().int().min(1).max(5).nullish(),
  tasteBalance: z.number().int().min(-2).max(2).nullish(),
  flavourNotes: z.array(z.string().max(40)).max(12).default([]),
  notes: z.string().max(4000).nullish(),
});

// The scale's readings only come with a new shot. An edit leaves them alone.
export const newShotSchema = shotInputSchema.extend({
  curve: z
    .object({
      stepS: z.literal(SHOT_CURVE_STEP_S),
      pourS: z.number().min(1).max(SHOT_CURVE_MAX_S),
      weightsG: z
        .array(z.number().min(0).max(250))
        .min(2)
        .max(SHOT_CURVE_MAX_S / SHOT_CURVE_STEP_S + 1),
    })
    .optional(),
});

// What went into the cup after the shot. A pattern needs milk to be poured into.
export const pourInputSchema = z
  .object({
    milkDrink: z.enum(MILK_DRINKS).nullable(),
    latteArt: z.enum(LATTE_ART_PATTERNS).nullable(),
  })
  .refine((p) => p.latteArt == null || p.milkDrink != null, {
    message: 'Pick the drink before the pattern',
    path: ['latteArt'],
  });

export const es1StageSchema = z
  .object({
    id: z.string(),
    kind: z.enum(['preinfusion', 'infusion', 'rampdown']),
    label: z.string().max(40).optional(),
    durationS: z.number(),
    pressureBar: z.number().min(L.pressureBar.min).max(L.pressureBar.max),
    endPressureBar: z.number().min(L.pressureBar.min).max(L.pressureBar.max),
    flowLimitMlS: z.number().min(L.flowMlS.min).max(L.flowMlS.max),
  })
  .strict()
  // Pre-infusion and the other steps each check against their own ES1_LIMITS bound.
  .superRefine((stage, ctx) => {
    const bound = stage.kind === 'preinfusion' ? L.preInfusion.durationS : L.stageDurationS;
    if (stage.durationS < bound.min || stage.durationS > bound.max) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['durationS'],
        message:
          stage.kind === 'preinfusion'
            ? `Pre-infusion runs ${bound.min}-${bound.max}s`
            : `A stage runs ${bound.min}-${bound.max}s`,
      });
    }
    if (stage.kind === 'preinfusion' && !Number.isInteger(stage.pressureBar)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pressureBar'],
        message: 'Pre-infusion holds a whole number of bar; the ES1 refuses a fraction',
      });
    }
  });

export const es1ProfileSchema = z
  .object({
    id: z.string(),
    name: z.string().min(1).max(50),
    description: z.string().max(PROFILE_DESCRIPTION_MAX).optional(),
    roasterName: z.string().max(PROFILE_ROASTER_MAX).optional(),
    doseG: z.number().min(L.doseG.min).max(L.doseG.max),
    ratio: z.number().min(L.ratio.min).max(L.ratio.max),
    brewTempC: z.number().min(L.tempC.min).max(L.tempC.max),
    // Unbounded because the scale is unknown, but it MUST stay in the schema or a save strips it.
    grindSize: z.number().finite().optional(),
    transition: z.enum(TRANSITIONS).optional(),
    decliningTemp: z.boolean().optional(),
    stages: z.array(es1StageSchema).min(L.stages.min).max(L.stages.max),
  })
  .refine((p) => p.stages.reduce((s, x) => s + x.durationS, 0) <= L.totalDurationS.max, {
    message: `Total shot time must be ${L.totalDurationS.max}s or less`,
    path: ['stages'],
  });

export const brewProfileInputSchema = z.object({
  name: z.string().min(1).max(50),
  description: z.string().max(PROFILE_DESCRIPTION_MAX).nullish(),
  isPublic: z.boolean().default(false),
  profile: es1ProfileSchema,
});

export const fellowConnectSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

// `accept` MUST be literally true: the server records it as the user's acknowledgement.
export const fellowOptInSchema = z.object({
  accept: z.literal(true),
});

// Fellow's id for a profile on the machine, not ours.
export const fellowActiveProfileSchema = z.object({
  profileId: z.string().min(1),
});

// Clerk owns these fields; the limits match Clerk's so a valid value is not rejected there.
// Both MAY be empty: signup does not ask for a name either.
export const accountUpdateSchema = z.object({
  firstName: z.string().trim().max(256),
  lastName: z.string().trim().max(256),
});

export const tempUnitSchema = z.object({ tempUnit: z.enum(TEMP_UNITS) });

// The date comes first, so ids sort by age.
export const announcementRefSchema = z.object({
  id: z
    .string()
    .max(80)
    .regex(/^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/),
});

// Empty clears the username, so the byline falls back to initials.
export const publicIdentitySchema = z.object({
  username: z
    .string()
    .trim()
    .transform((v) => v || null)
    .pipe(
      z
        .string()
        .superRefine((v, ctx) => {
          const problem = usernameProblem(v);
          if (problem) ctx.addIssue({ code: 'custom', message: problem });
        })
        .nullable(),
    )
    .nullable(),
  showRealName: z.boolean(),
});

export const changelogEntryInputSchema = z.object({
  title: z.string().trim().min(1, 'Give the update a title').max(120),
  version: z.string().trim().max(20).nullish(),
  publishedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  changes: z
    .array(z.object({ kind: z.enum(changeKinds), text: z.string().trim().min(1).max(300) }))
    .max(50),
  body: z.string().max(20000).default(''),
});

export type GrinderInput = z.infer<typeof grinderInputSchema>;
export type MachineInput = z.infer<typeof machineInputSchema>;
export type CoffeeInput = z.infer<typeof coffeeInputSchema>;
export type ShotInput = z.infer<typeof shotInputSchema>;
export type NewShotInput = z.infer<typeof newShotSchema>;
export type PourInput = z.infer<typeof pourInputSchema>;
export type BrewProfileInput = z.infer<typeof brewProfileInputSchema>;
export type ChangelogEntryInput = z.infer<typeof changelogEntryInputSchema>;
