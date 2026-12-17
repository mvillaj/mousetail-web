// Runs real suggestions to see how consistent they are. Every run is billed, so nothing is sent without --yes.
// Usage: pnpm eval:suggest [--runs=3] [--goal=clarity|sweetness|body] [--only=Name,Name] [--log=file.jsonl] [--yes]

import { appendFileSync, writeFileSync } from 'node:fs';
import {
  EDIT_LIMITS,
  FLAVOR_GOALS,
  baselineFor,
  targetsOf,
  type BaselineShot,
  type Coffee,
  type Es1Stage,
  type FlavorGoal,
  type ShotTargets,
  type SuggestedProfile,
} from '@brewlab/shared';
import { aiEnabled } from '../lib/ai.ts';
import { suggestProfile } from '../lib/suggest.ts';

const coffee = (over: Partial<Coffee> & Pick<Coffee, 'name'>): Coffee => ({
  id: 'eval',
  ownerId: 'eval',
  ownerName: 'eval',
  roaster: 'Sample roaster',
  origin: null,
  region: null,
  producer: null,
  varietal: null,
  process: null,
  roastLevel: null,
  altitudeMasl: null,
  roastDate: null,
  tastingNotes: [],
  url: null,
  notes: null,
  isPublic: false,
  clonedFromId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  pinnedAt: null,
  photoUrl: null,
  finishedAt: null,
  bagOpenedAt: null,
  freezer: [],
  spareBags: [],
  ...over,
});

// Spread across every roast and process, with notes that point different ways.
const COFFEES: Coffee[] = [
  coffee({
    name: 'Ethiopia Guji',
    origin: 'Ethiopia',
    process: 'washed',
    roastLevel: 'light',
    altitudeMasl: 2100,
    varietal: 'Heirloom',
    tastingNotes: ['jasmine', 'bergamot', 'lemon'],
  }),
  coffee({
    name: 'Ethiopia Sidama natural',
    origin: 'Ethiopia',
    process: 'natural',
    roastLevel: 'light',
    altitudeMasl: 2000,
    tastingNotes: ['blueberry', 'strawberry jam', 'cocoa'],
  }),
  coffee({
    name: 'Kenya Nyeri AB',
    origin: 'Kenya',
    process: 'washed',
    roastLevel: 'light',
    altitudeMasl: 1750,
    varietal: 'SL28, SL34',
    tastingNotes: ['blackcurrant', 'grapefruit', 'tomato'],
  }),
  coffee({
    name: 'Panama Gesha',
    origin: 'Panama',
    process: 'washed',
    roastLevel: 'light',
    altitudeMasl: 1650,
    varietal: 'Gesha',
    tastingNotes: ['jasmine', 'peach', 'honey'],
  }),
  coffee({
    name: 'Colombia Huila',
    origin: 'Colombia',
    process: 'washed',
    roastLevel: 'medium-light',
    altitudeMasl: 1700,
    tastingNotes: ['red apple', 'caramel', 'orange'],
  }),
  coffee({
    name: 'Colombia lychee co-ferment',
    origin: 'Colombia',
    process: 'experimental',
    roastLevel: 'medium-light',
    tastingNotes: ['lychee', 'rose', 'candy'],
  }),
  coffee({
    name: 'Costa Rica honey',
    origin: 'Costa Rica',
    process: 'honey',
    roastLevel: 'medium-light',
    altitudeMasl: 1500,
    tastingNotes: ['brown sugar', 'stone fruit', 'almond'],
  }),
  coffee({
    name: 'Rwanda Nyamasheke',
    origin: 'Rwanda',
    process: 'washed',
    roastLevel: 'medium-light',
    altitudeMasl: 1800,
    tastingNotes: ['cranberry', 'black tea', 'cane sugar'],
  }),
  coffee({
    name: 'Guatemala Huehuetenango',
    origin: 'Guatemala',
    process: 'washed',
    roastLevel: 'medium',
    altitudeMasl: 1850,
    tastingNotes: ['milk chocolate', 'toffee', 'plum'],
  }),
  coffee({
    name: 'Brazil Cerrado natural',
    origin: 'Brazil',
    process: 'natural',
    roastLevel: 'medium',
    altitudeMasl: 1100,
    tastingNotes: ['milk chocolate', 'hazelnut', 'peanut butter'],
  }),
  coffee({
    name: 'Colombia anaerobic',
    origin: 'Colombia',
    process: 'anaerobic',
    roastLevel: 'medium',
    tastingNotes: ['strawberry', 'brown sugar', 'tropical fruit'],
  }),
  coffee({
    name: 'Honduras Marcala',
    origin: 'Honduras',
    process: 'washed',
    roastLevel: 'medium',
    altitudeMasl: 1400,
    tastingNotes: ['caramel', 'red apple', 'walnut'],
  }),
  coffee({
    name: 'House blend',
    roastLevel: 'medium',
    tastingNotes: ['chocolate', 'cherry', 'caramel'],
    notes: 'Brazil and Colombia, built for milk drinks.',
  }),
  coffee({
    name: 'Peru Cajamarca',
    origin: 'Peru',
    process: 'washed',
    roastLevel: 'medium-dark',
    altitudeMasl: 1900,
    tastingNotes: ['dark chocolate', 'molasses', 'orange peel'],
  }),
  coffee({
    name: 'Mexico Chiapas',
    origin: 'Mexico',
    process: 'washed',
    roastLevel: 'medium-dark',
    altitudeMasl: 1200,
    tastingNotes: ['cocoa', 'brown sugar', 'cinnamon'],
  }),
  coffee({
    name: 'Sumatra Gayo',
    origin: 'Indonesia',
    process: 'other',
    roastLevel: 'medium-dark',
    altitudeMasl: 1500,
    notes: 'Wet-hulled.',
    tastingNotes: ['cedar', 'dark chocolate', 'earth'],
  }),
  coffee({
    name: 'Italian-style espresso',
    roastLevel: 'dark',
    tastingNotes: ['dark chocolate', 'roasted nuts', 'smoke'],
  }),
  coffee({
    name: 'French roast',
    roastLevel: 'dark',
    process: 'washed',
    tastingNotes: ['bittersweet chocolate', 'char'],
  }),
  coffee({
    name: 'Unknown roast natural',
    process: 'natural',
    tastingNotes: ['berry', 'chocolate'],
  }),
  coffee({ name: 'Bare bag', roaster: 'Unknown' }),
];

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const runs = Number(arg('runs') ?? 3);
if (!Number.isInteger(runs) || runs < 1) {
  console.error('--runs must be a whole number, 1 or more.');
  process.exit(1);
}
const goal = arg('goal') as FlavorGoal | undefined;
if (goal && !FLAVOR_GOALS.includes(goal)) {
  console.error(`--goal must be one of ${FLAVOR_GOALS.join(', ')}.`);
  process.exit(1);
}

const only = arg('only')?.split(',');
const unknown = only?.filter((name) => !COFFEES.some((c) => c.name === name)) ?? [];
if (unknown.length) {
  console.error(`No sample coffee named: ${unknown.join(', ')}`);
  process.exit(1);
}
const chosen = only ? COFFEES.filter((c) => only.includes(c.name)) : COFFEES;
const logPath = arg('log');

const calls = chosen.length * runs;
if (!process.argv.includes('--yes')) {
  console.log(
    `This would make ${calls} billed model calls (${chosen.length} coffees × ${runs} runs). ` +
      'Run again with --yes to spend it.',
  );
  process.exit(0);
}
if (!aiEnabled()) {
  console.error('No Anthropic credentials on this machine. See aiUnavailableReason in lib/ai.ts.');
  process.exit(1);
}

type Stage = Omit<Es1Stage, 'id'>;
const shapeOf = (s: SuggestedProfile) =>
  JSON.stringify({
    t: s.profile.brewTempC,
    r: s.profile.ratio,
    tr: s.profile.transition,
    dt: s.profile.decliningTemp,
    st: s.profile.stages.map(({ id: _id, ...st }) => st),
  });

// Phases after the first infusion that start after the usual yield point, so may never run.
function lateStarts(stages: Stage[]): number {
  const first = stages.findIndex((st) => st.kind === 'infusion');
  let t = 0;
  let late = 0;
  stages.forEach((st, i) => {
    if (i > first && t > EDIT_LIMITS.lateStartS) late++;
    t += st.durationS;
  });
  return late;
}

// Which of the model's raw values the clamp cut back, to tell its choices from the clamp's.
function clamped(base: BaselineShot, t: ShotTargets): string[] {
  const L = EDIT_LIMITS;
  const from = targetsOf(base);
  const out: string[] = [];
  const over = (name: string, v: number | null, was: number | null, limit: number) => {
    if (v != null && was != null && Math.abs(v - was) > limit) out.push(`${name} ${was} → ${v}`);
  };
  over('brewTempF', t.brewTempF, from.brewTempF, L.tempF);
  over('ratio', t.ratio, from.ratio, L.ratio);
  over('preInfusionS', t.preInfusionS, from.preInfusionS, L.preInfusionS);
  over('preInfusionBar', t.preInfusionBar, from.preInfusionBar, L.preInfusionBar);
  t.infusion.forEach((step, i) => {
    const was = from.infusion[i];
    over(`infusion[${i}].durationS`, step.durationS, was?.durationS ?? null, L.stageS);
    over(`infusion[${i}].pressureBar`, step.pressureBar, was?.pressureBar ?? null, L.stageBar);
  });
  const outside = (name: string, v: number | null, min: number, max: number) => {
    if (v != null && (v < min || v > max)) out.push(`${name} ${v}`);
  };
  outside('fillFlowMlS', t.fillFlowMlS, L.fillFlowMlS.min, L.fillFlowMlS.max);
  outside('rampEndBar', t.rampEndBar, L.rampEndBar.min, L.rampEndBar.max);
  return out;
}

const range = (xs: number[]) => {
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  return lo === hi ? `${lo}` : `${lo}-${hi}`;
};
const toF = (c: number) => Math.round((c * 9) / 5 + 32);

interface Row {
  name: string;
  results: SuggestedProfile[];
  clampedRuns: number;
  failures: string[];
  baseLate: number;
}

const tokens = { input: 0, output: 0 };

async function evalCoffee(c: Coffee): Promise<Row> {
  const row: Row = {
    name: c.name,
    results: [],
    clampedRuns: 0,
    failures: [],
    baseLate: lateStarts(baselineFor(c).stages),
  };
  for (let i = 0; i < runs; i++) {
    try {
      const outcome = await suggestProfile(c, goal, (n) => `e${n}`);
      tokens.input += outcome.usage?.input_tokens ?? 0;
      tokens.output += outcome.usage?.output_tokens ?? 0;
      if (outcome.ok) {
        row.results.push(outcome.suggestion);
        const cut = clamped(baselineFor(c), outcome.shot);
        if (cut.length) row.clampedRuns++;
        if (logPath) {
          const { flavorGoal, rationale, changes } = outcome.suggestion;
          const entry = { coffee: c.name, run: i + 1, flavorGoal, shot: outcome.shot };
          appendFileSync(
            logPath,
            JSON.stringify({ ...entry, clamped: cut, changes, rationale }) + '\n',
          );
        }
      } else {
        const failure = outcome.detail ? `${outcome.error} (${outcome.detail})` : outcome.error;
        row.failures.push(failure);
        if (logPath) {
          appendFileSync(logPath, JSON.stringify({ coffee: c.name, run: i + 1, failure }) + '\n');
        }
      }
    } catch (err) {
      row.failures.push((err as Error).message);
    }
  }
  return row;
}

// A few at a time: quicker than one by one, gentler than all at once.
if (logPath) writeFileSync(logPath, '');
const rows: Row[] = [];
for (let i = 0; i < chosen.length; i += 4) {
  rows.push(...(await Promise.all(chosen.slice(i, i + 4).map(evalCoffee))));
  console.error(`${Math.min(i + 4, chosen.length)}/${chosen.length} coffees done`);
}

let identical = 0;
let agreedGoal = 0;
for (const row of rows) {
  const ok = row.results;
  if (!ok.length) {
    console.log(`${row.name}: every run failed (${row.failures.join('; ')})`);
    continue;
  }
  const distinct = new Set(ok.map(shapeOf)).size;
  const goals = new Map<string, number>();
  for (const s of ok) goals.set(s.flavorGoal, (goals.get(s.flavorGoal) ?? 0) + 1);
  if (distinct === 1) identical++;
  if (goals.size === 1) agreedGoal++;
  const toggles = ok.filter((s) => s.profile.transition === 'fast' || s.profile.decliningTemp);
  const late = ok.filter((s) => lateStarts(s.profile.stages) > 0).length;
  console.log(
    [
      row.name,
      `goals ${[...goals].map(([g, n]) => `${g}×${n}`).join(' ')}`,
      `temp ${range(ok.map((s) => toF(s.profile.brewTempC)))} °F`,
      `ratio ${range(ok.map((s) => s.profile.ratio))}`,
      `phases ${range(ok.map((s) => s.profile.stages.reduce((t, st) => t + st.durationS, 0)))} s`,
      `distinct ${distinct}/${ok.length}`,
      `toggles ${toggles.length}/${ok.length}`,
      `clamped ${row.clampedRuns}/${ok.length}`,
      `late ${late}/${ok.length}${row.baseLate ? ' (baseline too)' : ''}`,
      row.failures.length ? `failed ${row.failures.length}` : '',
    ]
      .filter(Boolean)
      .join(' | '),
  );
}

const answered = rows.filter((r) => r.results.length).length;
console.log(
  `\n${identical}/${answered} coffees gave the same profile every run; ` +
    `${agreedGoal}/${answered} chose the same goal every run. ` +
    `${rows.filter((r) => r.baseLate).length} baselines already start a phase after ${EDIT_LIMITS.lateStartS} s. ` +
    `Tokens: ${tokens.input} in, ${tokens.output} out.`,
);
