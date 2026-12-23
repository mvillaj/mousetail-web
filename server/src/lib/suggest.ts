import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';
import {
  FLAVOR_GOALS,
  PROFILE_ROASTER_MAX,
  TRANSITIONS,
  applyTargets,
  baselineFor,
  describeEdits,
  es1ProfileSchema,
  formatRatio,
  implausibleTargets,
  profileSuggestionSchema,
  shotToProfile,
  targetsOf,
  type BaselineShot,
  type Coffee,
  type FlavorGoal,
  type ShotTargets,
  type SuggestedProfile,
  type TempUnit,
} from '@brewlab/shared';
import { AI_EFFORT, AI_FALLBACK, AI_MODEL, aiClient } from './ai.ts';
import type { ModelUsage } from './ai-budget.ts';
import { ES1_GUIDE } from './es1Guide.ts';

// Structured outputs need every property `required` and `additionalProperties: false`. Mirrors packages/shared/src/ai.ts.
const SHOT_SCHEMA = {
  type: 'object',
  properties: {
    brewTempF: { type: 'integer' },
    ratio: { type: 'number' },
    preInfusionS: { type: ['integer', 'null'] },
    preInfusionBar: { type: ['integer', 'null'] },
    fillFlowMlS: { type: ['number', 'null'] },
    infusion: {
      type: 'array',
      items: {
        type: 'object',
        properties: { durationS: { type: 'integer' }, pressureBar: { type: 'number' } },
        required: ['durationS', 'pressureBar'],
        additionalProperties: false,
      },
    },
    rampDown: { type: 'boolean' },
    rampEndBar: { type: ['number', 'null'] },
    transition: { type: 'string', enum: [...TRANSITIONS] },
    decliningTemp: { type: 'boolean' },
  },
  required: [
    'brewTempF',
    'ratio',
    'preInfusionS',
    'preInfusionBar',
    'fillFlowMlS',
    'infusion',
    'rampDown',
    'rampEndBar',
    'transition',
    'decliningTemp',
  ],
  additionalProperties: false,
} as const;

const PROFILE_SCHEMA = {
  type: 'object',
  properties: {
    flavorGoal: { type: 'string', enum: [...FLAVOR_GOALS] },
    description: { type: 'string' },
    shot: SHOT_SCHEMA,
    rationale: { type: 'string' },
  },
  required: ['flavorGoal', 'description', 'shot', 'rationale'],
  additionalProperties: false,
} as const;

const SYSTEM =
  'You adjust a starting espresso profile for the Fellow Espresso Series 1.\n\n' +
  'Fixed rules have already worked out a baseline shot from the coffee, so the same coffee ' +
  'always starts from the same curve. Choose a flavor goal, then make the few edits that ' +
  "bring out this coffee's best, within the limits in the guide. Code clamps every edit " +
  'and rejects an answer far outside them, so stay inside the limits.\n\n' +
  'Work in Fahrenheit throughout. Do not state a temperature, in any unit, in the description ' +
  'or rationale: the person may read Celsius, and sees the number beside your words.\n\n' +
  'flavorGoal: the goal you chose, or the one the person asked for.\n' +
  'shot: the baseline JSON you are given, with your edits applied. Every field is the value ' +
  'the shot ends up with, never a change: to lower 201 °F by 2, send 199. Copy every value ' +
  'you leave alone exactly, keep one infusion entry per infusion step in order, and leave ' +
  'null whatever the baseline has as null.\n' +
  'description: one sentence, under 120 characters, saying what the profile is for.\n' +
  'rationale: at most three short sentences, under 80 words, on what the shot does and why ' +
  'it suits this coffee, in terms a person dialling in would recognise. The changes are ' +
  'listed beside it, so give the reason, not the numbers. If you changed transitions or ' +
  "declining temperature, say that its effect on this machine isn't known yet.\n\n" +
  'Write the description and rationale the way a barista talks a friend through a bag at ' +
  'the bar: plain, warm, direct, and in the second person. Talk about the cup first: what ' +
  'it will taste like, then what the shot does to get there. Use contractions. Do not open ' +
  'with "This profile" or "This shot", and avoid stock phrases such as "designed to", ' +
  '"aims to", "highlight", "accentuate", "showcase", "balanced", "nuanced" and "notes of". ' +
  'No lists, no hedging filler.\n' +
  'Call the baseline "the starting shot"; the person never sees the word baseline. When ' +
  'you leave something alone, say why it already fits, not that it stays put or goes back ' +
  'as is. The person cannot reply to you, so do not ask them to tell you anything.\n' +
  'Stiff: "This profile is designed to highlight the delicate floral notes through a ' +
  'gentle, extended pre-infusion."\n' +
  'Better: "Jasmine first, then a clean lemon finish. A slow, gentle start keeps this ' +
  'light roast from turning sour."\n' +
  'The example shows the voice, not a template: open each answer in your own words.\n\n' +
  `<guide>\n${ES1_GUIDE}</guide>`;

function describeCoffee(c: Coffee): string {
  return [
    `Name: ${c.name}`,
    `Roaster: ${c.roaster}`,
    c.origin && `Origin: ${c.origin}${c.region ? `, ${c.region}` : ''}`,
    c.varietal && `Varietal: ${c.varietal}`,
    c.process && `Process: ${c.process}`,
    c.roastLevel && `Roast level: ${c.roastLevel}`,
    c.altitudeMasl && `Altitude: ${c.altitudeMasl} masl`,
    c.tastingNotes.length ? `Tasting notes: ${c.tastingNotes.join(', ')}` : '',
    c.notes && `Your notes: ${c.notes}`,
  ]
    .filter(Boolean)
    .join('\n');
}

// The baseline as the model reads it: numbers and timing first, then why.
export function describeBaseline(b: BaselineShot): string {
  let t = 0;
  const stages = b.stages.map((st) => {
    const bar =
      st.pressureBar === st.endPressureBar
        ? `${st.pressureBar} bar`
        : `${st.pressureBar} to ${st.endPressureBar} bar`;
    const fill = st.kind === 'preinfusion' ? `, filling at ${st.flowLimitMlS} ml/s` : '';
    const line = `- ${st.label}: ${t}-${t + st.durationS} s, ${st.durationS} s at ${bar}${fill}`;
    t += st.durationS;
    return line;
  });
  return [
    `${b.brewTempF} °F, ${b.doseG} g at ${formatRatio(b.ratio)}, ${t} s of phases.`,
    ...stages,
    `Transitions ${b.transition}. Declining temperature ${b.decliningTemp ? 'on' : 'off'}.`,
    '',
    'Why:',
    ...b.reasons.map((r) => `- ${r}`),
  ].join('\n');
}

export interface SuggestCall {
  model: string;
  usage: ModelUsage | null | undefined;
}

// `shot` is what the model sent, before clamping; the route ignores it, the eval script logs it.
// `detail` says what was wrong with the answer, for logs rather than the person.
export type SuggestAnswer =
  | { ok: true; suggestion: SuggestedProfile; shot: ShotTargets }
  | { ok: false; error: string; detail?: string };

export type SuggestOutcome = SuggestAnswer & SuggestCall;

// Shared by the route and the eval script. Throws only for API failures; a bad answer is an outcome.
export async function suggestProfile(
  coffee: Coffee,
  goal: FlavorGoal | undefined,
  stageId: (i: number) => string,
  unit?: TempUnit,
): Promise<SuggestOutcome> {
  const base = baselineFor(coffee);
  const goalLine = goal
    ? `Goal: ${goal}. The person asked for this one, so use it.`
    : 'Goal: choose the one that best suits this coffee.';

  const response = await aiClient().beta.messages.parse({
    ...AI_FALLBACK,
    model: AI_MODEL,
    max_tokens: 8000,
    thinking: { type: 'adaptive' },
    system: SYSTEM,
    messages: [
      {
        role: 'user',
        content:
          `The coffee:\n${describeCoffee(coffee)}\n\n` +
          `The baseline shot:\n${describeBaseline(base)}\n\n` +
          `The baseline in the shape of your answer:\n${JSON.stringify(targetsOf(base), null, 2)}\n\n` +
          goalLine,
      },
    ],
    output_config: { effort: AI_EFFORT, format: jsonSchemaOutputFormat(PROFILE_SCHEMA) },
  });
  return {
    ...readAnswer(coffee, goal, response.parsed_output, stageId, unit),
    model: response.model,
    usage: response.usage,
  };
}

// The model's answer checked, clamped and turned into a profile. Pure, so it is testable without a model.
export function readAnswer(
  coffee: Coffee,
  goal: FlavorGoal | undefined,
  answer: unknown,
  stageId: (i: number) => string,
  unit?: TempUnit,
): SuggestAnswer {
  const base = baselineFor(coffee);
  const check = profileSuggestionSchema.safeParse(answer);
  if (!check.success) {
    return { ok: false, error: 'Could not design a profile for that coffee.' };
  }
  const s = check.data;
  const problems = implausibleTargets(base, s.shot);
  if (problems.length) {
    return {
      ok: false,
      error: 'Could not design a profile for that coffee.',
      detail: problems.join('; '),
    };
  }
  const shot = applyTargets(base, s.shot);

  // Already within limits by construction, but held to the same standard as user input.
  const profile = {
    ...shotToProfile(shot, s.description, coffee.name, stageId),
    // A coffee's roaster may run longer than a profile's.
    roasterName: coffee.roaster.trim().slice(0, PROFILE_ROASTER_MAX),
  };
  const valid = es1ProfileSchema.safeParse(profile);
  if (!valid.success) {
    return {
      ok: false,
      error: `The suggestion fell outside the machine's limits: ${
        valid.error.issues[0]?.message ?? 'invalid profile'
      }`,
    };
  }

  return {
    ok: true,
    shot: s.shot,
    suggestion: {
      profile,
      rationale: s.rationale,
      coffeeName: coffee.name,
      flavorGoal: goal ?? s.flavorGoal,
      changes: describeEdits(base, shot, unit),
    },
  };
}
