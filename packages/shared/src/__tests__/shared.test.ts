import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  BUILT_IN_GRINDERS,
  GRINDERS_BY_ID,
  calibrateFromTwoPoints,
  grindSettingError,
  convertSetting,
  grindBucket,
  micronsToSetting,
  settingToMicrons,
  snapToScale,
  specToUserGrinder,
} from '../grinders.ts';
import {
  ES1_LIMITS,
  STOCK_PROFILES,
  makeStage,
  peakPressureBar,
  pressureCurve,
  totalDurationS,
  yieldG,
} from '../es1.ts';
import {
  BUILT_IN_MACHINES,
  NO_MACHINE_CAPABILITIES,
  activeMachine,
  capabilitiesOf,
  specToUserMachine,
} from '../machines.ts';
import { brewProfileInputSchema } from '../schemas.ts';
import { PROFILE_DESCRIPTION_MAX, PROFILE_ROASTER_MAX } from '../values.ts';
import { coffeeExtractionSchema, shotToProfile, suggestProfileRequestSchema } from '../ai.ts';
import {
  fitProfileName,
  sameProfileName,
  uniqueProfileName,
  profileNameFor,
} from '../profile-names.ts';
import {
  EDIT_LIMITS,
  applyTargets,
  baselineFor,
  describeEdits,
  implausibleTargets,
  targetsOf,
  type BaselineShot,
  type ShotTargets,
} from '../baseline.ts';
import { DEFAULT_TRANSITION, buildStages, snapRatio, splitStages, type StageKind } from '../es1.ts';
import { roundF } from '../temp.ts';
import {
  accountUpdateSchema,
  coffeeInputSchema,
  es1ProfileSchema,
  es1StageSchema,
  fellowOptInSchema,
  freezeBagSchema,
  freezerStintSchema,
  newBagSchema,
  spareBagSchema,
  pourInputSchema,
  newShotSchema,
  shotInputSchema,
} from '../schemas.ts';
import { flowRate, isDialedIn, ratioOf, suggestNextShot } from '../dialin.ts';
import {
  RECOMMENDATIONS_BY_ID,
  RECOMMENDED_GRINDERS,
  RECOMMENDED_MACHINES,
  priceTier,
  sortByPrice,
} from '../recommendations.ts';

const g = (id: string) => specToUserGrinder(GRINDERS_BY_ID[id]);

test('every built-in grinder has a unique id and a sane dial', () => {
  const ids = new Set<string>();
  for (const spec of BUILT_IN_GRINDERS) {
    assert.ok(!ids.has(spec.id), `duplicate grinder id: ${spec.id}`);
    ids.add(spec.id);
    assert.ok(spec.scale.max > spec.scale.min, `${spec.id} dial is inverted`);
    assert.ok(spec.scale.step > 0, `${spec.id} step must be positive`);
  }
});

test('every espresso range lands inside a plausible espresso particle window', () => {
  // A grinder whose own espresso window maps far off would break every conversion through it.
  for (const spec of BUILT_IN_GRINDERS) {
    if (!spec.espressoRange) continue;
    const [lo, hi] = spec.espressoRange;
    const loUm = settingToMicrons(specToUserGrinder(spec), lo);
    const hiUm = settingToMicrons(specToUserGrinder(spec), hi);
    assert.ok(loUm >= 150 && loUm <= 320, `${spec.id} fine end is ${Math.round(loUm)}µm`);
    assert.ok(hiUm >= 300 && hiUm <= 520, `${spec.id} coarse end is ${Math.round(hiUm)}µm`);
    assert.ok(hiUm > loUm, `${spec.id} espresso range is backwards`);
  }
});

test('converting a setting there and back is stable within one step', () => {
  const from = g('fellow-opus-2');
  const to = g('1zpresso-j-ultra');
  for (const setting of [0.4, 0.8, 1.2, 1.6]) {
    const there = convertSetting(from, setting, to);
    const back = convertSetting(to, there.setting, from);
    assert.ok(
      Math.abs(back.setting - setting) <= from.scale.step,
      `round trip drifted: ${setting} -> ${there.setting} -> ${back.setting}`,
    );
  }
});

test('conversion confidence is the weaker of the two calibrations', () => {
  const measured = {
    name: 'calibrated',
    scale: g('niche-zero').scale,
    calibration: calibrateFromTwoPoints(
      { setting: 10, microns: 230 },
      { setting: 25, microns: 455 },
    ),
  };
  const estimated = g('fellow-opus-2');
  assert.equal(convertSetting(measured, 30, estimated).confidence, 'estimated');
  assert.equal(convertSetting(estimated, 4, measured).confidence, 'estimated');
});

test('a setting off the end of the target dial is flagged, not silently clamped away', () => {
  const ode = g('fellow-ode-2');
  const jMax = g('1zpresso-j-max');
  const result = convertSetting(ode, 11, jMax); // very coarse -> past the end of the J-Max dial
  assert.equal(result.outOfRange, true);
  assert.equal(result.setting, jMax.scale.max);
});

test('the Opus 2 is a stepless 0-10 dial, not the original 41 clicks', () => {
  const opus2 = GRINDERS_BY_ID['fellow-opus-2'];
  assert.equal(opus2.scale.kind, 'stepless');
  assert.deepEqual([opus2.scale.min, opus2.scale.max], [0, 10]);
  assert.equal(opus2.burrSizeMm, 48);
});

test('the K6 counts particle size per click, not the 16 µm of burr travel', () => {
  const setting = micronsToSetting(g('kingrinder-k6'), 300);
  assert.ok(setting > 30 && setting < 37, `300 µm landed on click ${setting}`);
});

test('grind settings must be on the dial and, for stepped dials, on a step', () => {
  const opus = g('fellow-opus'); // clicks 1-41
  assert.equal(grindSettingError(opus, 12), null);
  assert.match(grindSettingError(opus, 0)!, /goes from 1 to 41$/);
  assert.match(grindSettingError(opus, 42)!, /goes from 1 to 41$/);
  assert.match(grindSettingError(opus, 4.5)!, /steps of 1$/);

  const ode = g('fellow-ode-2'); // stepped, 0.1 marks
  assert.equal(grindSettingError(ode, 2.3), null); // 0.1-step float dust must not trip it
  assert.match(grindSettingError(ode, 2.35)!, /steps of 0\.1$/);

  const opus2 = g('fellow-opus-2'); // stepless: range only
  assert.equal(grindSettingError(opus2, 1.25), null);
  assert.match(grindSettingError(opus2, 10.5)!, /goes from 0 to 10$/);
  assert.equal(grindSettingError(opus2, Number.NaN), 'Grind setting must be a number');
});

test('snapping respects step size without floating-point dust', () => {
  const df64 = g('df64'); // 0.1 turn steps
  assert.equal(snapToScale(df64, 1.23), 1.2);
  assert.equal(snapToScale(df64, 1.26), 1.3);
  assert.equal(snapToScale(df64, -5), 0);
  assert.equal(snapToScale(df64, 99), 10);
});

test('snapping always lands on a setting the dial has', () => {
  const dial = (min: number, max: number, step: number) => ({
    ...g('fellow-opus'),
    scale: { kind: 'stepped' as const, min, max, step, unitLabel: 'marks' },
  });
  const offset = dial(0.5, 40.5, 1); // the minimum has a decimal the step does not
  assert.equal(snapToScale(offset, 2.5), 2.5);
  assert.equal(snapToScale(offset, 99), 40.5);
  assert.equal(snapToScale(dial(0, 41, 3), 41), 39); // the last whole step is short of the end
  assert.equal(snapToScale(dial(0, 0.3, 0.1), 0.3), 0.3); // 0.3 / 0.1 is 2.999…
});

test('two-point calibration reproduces its own reference points', () => {
  const cal = calibrateFromTwoPoints({ setting: 10, microns: 300 }, { setting: 20, microns: 500 });
  const grinder = { name: 'test', scale: g('niche-zero').scale, calibration: cal };
  assert.equal(settingToMicrons(grinder, 10), 300);
  assert.equal(settingToMicrons(grinder, 20), 500);
  assert.throws(() =>
    calibrateFromTwoPoints({ setting: 5, microns: 200 }, { setting: 5, microns: 400 }),
  );
});

test('grind buckets are ordered and cover the range', () => {
  assert.equal(grindBucket(250), 'Espresso');
  assert.equal(grindBucket(600), 'Medium (pour over)');
  assert.equal(grindBucket(1200), 'Extra coarse (cold brew)');
});

// Fellow's own Dark Roast notes, as the machine returns them: 542 characters.
const DARK_ROAST_NOTES =
  'Designed to reduce extraction and concentrate the best-tasting compounds from darker coffees by brewing at a lower-than-standard temperature and a shorter ratio and smaller beverage mass. Running a steady 8 bar keeps the extraction direct and consistent, emphasizing body and sweetness while helping avoid harsh, ashy, or overly bitter flavors that can show up when dark roasts are pushed too far. In the cup, expect a tighter, more syrupy espresso with dense texture, lower perceived acidity, and a more compact, roasty-sweet flavor profile.';

test("a profile saves with Fellow's longest description, and refuses one past the limit", () => {
  const stock = STOCK_PROFILES[0]!;
  const input = (description: string) => ({
    name: stock.name,
    description,
    profile: { ...stock, id: 'prf_1', description },
  });
  assert.equal(DARK_ROAST_NOTES.length, 542);
  assert.ok(brewProfileInputSchema.safeParse(input(DARK_ROAST_NOTES)).success);
  assert.ok(brewProfileInputSchema.safeParse(input('x'.repeat(PROFILE_DESCRIPTION_MAX))).success);
  assert.equal(
    brewProfileInputSchema.safeParse(input('x'.repeat(PROFILE_DESCRIPTION_MAX + 1))).success,
    false,
  );
});

test('every stock profile is inside the ES1 hardware limits', () => {
  for (const p of STOCK_PROFILES) {
    assert.ok(p.brewTempC >= ES1_LIMITS.tempC.min && p.brewTempC <= ES1_LIMITS.tempC.max, p.name);
    assert.ok(p.stages.length >= 1 && p.stages.length <= ES1_LIMITS.stages.max, p.name);
    assert.ok(totalDurationS(p) <= ES1_LIMITS.totalDurationS.max, p.name);
    for (const s of p.stages) {
      assert.ok(s.pressureBar <= ES1_LIMITS.pressureBar.max, `${p.name}: ${s.pressureBar} bar`);
      assert.ok(
        s.endPressureBar <= ES1_LIMITS.pressureBar.max,
        `${p.name}: ${s.endPressureBar} bar`,
      );
      assert.ok(s.flowLimitMlS <= ES1_LIMITS.flowMlS.max, `${p.name}: ${s.flowLimitMlS} ml/s`);
      assert.ok(s.durationS >= 1, `${p.name}: ${s.durationS}s stage`);
    }
  }
});

test('the pressure curve starts at t=0 and ends at the shot length', () => {
  const lever = STOCK_PROFILES.find((p) => p.name === 'Lever')!;
  const curve = pressureCurve(lever);
  assert.equal(curve[0].t, 0);
  assert.equal(curve[curve.length - 1].t, totalDurationS(lever));
  // The Lever profile descends: its last infusion pressure is below its first.
  assert.ok(lever.stages[lever.stages.length - 1].pressureBar < lever.stages[1].pressureBar);
});

test('yield follows dose and ratio', () => {
  assert.equal(yieldG({ doseG: 18, ratio: 2 }), 36);
  assert.equal(yieldG({ doseG: 18, ratio: 2.5 }), 45);
});

test('dial-in suggests finer for a fast sour shot and coarser for a slow bitter one', () => {
  const fastSour = suggestNextShot({ doseG: 18, yieldG: 44, shotTimeS: 16, tasteBalance: -2 });
  assert.equal(fastSour.direction, 'finer');
  assert.equal(fastSour.confidence, 'high');

  const slowBitter = suggestNextShot({ doseG: 18, yieldG: 40, shotTimeS: 36, tasteBalance: 2 });
  assert.equal(slowBitter.direction, 'coarser');

  const onTarget = suggestNextShot({ doseG: 18, yieldG: 48, shotTimeS: 29, tasteBalance: 0 });
  assert.equal(onTarget.direction, 'hold');
});

test('on-time but off-taste shots change the ratio, not the grind', () => {
  assert.equal(
    suggestNextShot({ doseG: 18, yieldG: 36, shotTimeS: 28, tasteBalance: -1 }).direction,
    'more-yield',
  );
  assert.equal(
    suggestNextShot({ doseG: 18, yieldG: 36, shotTimeS: 28, tasteBalance: 1 }).direction,
    'less-yield',
  );
});

test('a ratio change carries its target ratio, as the headline rounds it', () => {
  const sour = suggestNextShot({ doseG: 18, yieldG: 36, shotTimeS: 28, tasteBalance: -1 });
  assert.equal(sour.targetRatio, 2.2);
  assert.match(sour.headline, /1:2\.2$/);
  const bitter = suggestNextShot({ doseG: 18.2, yieldG: 27.5, shotTimeS: 28, tasteBalance: 1 });
  assert.equal(bitter.targetRatio, 1.4);
  assert.equal(
    suggestNextShot({ doseG: 18, yieldG: 44, shotTimeS: 16, tasteBalance: -2 }).targetRatio,
    undefined,
  );
});

test('a whole ratio reads without a trailing .0', () => {
  const hold = suggestNextShot({ doseG: 18, yieldG: 36, shotTimeS: 28, tasteBalance: 0 });
  assert.match(hold.reason, /at 1:2 is inside/);
  const longer = suggestNextShot({
    doseG: 18,
    yieldG: 30.6,
    shotTimeS: 28,
    tasteBalance: -1,
    profileRatio: 2,
  });
  assert.equal(longer.headline, 'Pull longer — try 1:2');
});

test('a shot with no taste rating gets a low-confidence hold', () => {
  const s = suggestNextShot({ doseG: 18, yieldG: 36, shotTimeS: 28 });
  assert.equal(s.direction, 'hold');
  assert.equal(s.confidence, 'low');
});

test('flow rate excludes pre-infusion', () => {
  assert.equal(ratioOf({ doseG: 18, yieldG: 36, shotTimeS: 28 }), 2);
  assert.equal(flowRate({ doseG: 18, yieldG: 36, shotTimeS: 30, preInfusionS: 10 }), 1.8);
});

test('every built-in machine round-trips through specToUserMachine', () => {
  for (const spec of BUILT_IN_MACHINES) {
    const m = specToUserMachine(spec);
    assert.equal(m.builtInId, spec.id, spec.id);
    assert.ok(m.name.includes(spec.model), spec.id);
    assert.deepEqual(m.capabilities, spec.capabilities, spec.id);
    assert.deepEqual(m.limits, spec.limits, spec.id);
    assert.ok(m.limits.tempC.min < m.limits.tempC.max, spec.id);
  }
});

test('specToUserMachine copies rather than aliases the spec', () => {
  const spec = BUILT_IN_MACHINES.find((m) => m.id === 'fellow-es1')!;
  const mine = specToUserMachine(spec);
  mine.limits.tempC.max = 200;
  mine.capabilities.profiling = 'none';
  assert.equal(spec.limits.tempC.max, 94, 'catalogue temp must not be mutated');
  assert.equal(spec.capabilities.profiling, 'pressure', 'catalogue capability must not be mutated');
});

test('the ES1 spec agrees with the ES1 profile limits', () => {
  const es1 = BUILT_IN_MACHINES.find((m) => m.id === 'fellow-es1')!;
  assert.equal(es1.limits.tempC.min, ES1_LIMITS.tempC.min);
  assert.equal(es1.limits.tempC.max, ES1_LIMITS.tempC.max);
  assert.equal(es1.limits.maxPressureBar, ES1_LIMITS.pressureBar.max);
});

test('only a machine that profiles offers a profile studio', () => {
  const es1 = BUILT_IN_MACHINES.find((m) => m.id === 'fellow-es1')!;
  const generic = BUILT_IN_MACHINES.find((m) => m.id === 'generic-espresso')!;
  assert.equal(es1.capabilities.profiling, 'pressure');
  assert.equal(es1.capabilities.cloud, 'fellow');
  assert.equal(generic.capabilities.profiling, 'none');
  assert.equal(generic.capabilities.cloud, null, 'a machine we cannot talk to gets no cloud page');
});

test('activeMachine prefers the default and falls back to the first', () => {
  const a = { id: 'a', isDefault: false };
  const b = { id: 'b', isDefault: true };
  assert.equal(activeMachine([a, b])?.id, 'b');
  assert.equal(activeMachine([a])?.id, 'a', 'no default: fall back rather than strand the user');
  assert.equal(activeMachine([]), null);
});

test('capabilitiesOf treats an empty bench as the plain logbook', () => {
  assert.deepEqual(capabilitiesOf(null), NO_MACHINE_CAPABILITIES);
  assert.equal(capabilitiesOf(null).profiling, 'none');
  assert.equal(capabilitiesOf(null).cloud, null);
});

// Suggestions must be deterministic and stay within machine limits whatever the model sends.
const ROASTS = [null, 'light', 'medium-light', 'medium', 'medium-dark', 'dark'] as const;
const PROCESSES = [
  null,
  'washed',
  'natural',
  'honey',
  'anaerobic',
  'experimental',
  'other',
] as const;
const ALTITUDES = [null, 900, 1500, 2200];
const HI_FI = { roastLevel: 'medium-dark', process: 'natural', altitudeMasl: 1000 } as const;
const LIGHT = { roastLevel: 'light', process: null, altitudeMasl: null } as const;
const DARK = { roastLevel: 'dark', process: 'washed', altitudeMasl: null } as const;

// The model's answer: the baseline with some values replaced.
const edit = (base: BaselineShot, changes: Partial<ShotTargets>) =>
  applyTargets(base, { ...targetsOf(base), ...changes });
const durations = (shot: BaselineShot) => shot.stages.map((st) => st.durationS);
const total = (shot: BaselineShot) => durations(shot).reduce((a, b) => a + b, 0);
const startOf = (shot: BaselineShot, i: number) =>
  shot.stages.slice(0, i).reduce((sum, st) => sum + st.durationS, 0);

const MOST: ShotTargets = {
  brewTempF: 999,
  ratio: 99,
  preInfusionS: 99,
  preInfusionBar: 99,
  fillFlowMlS: 99,
  infusion: [
    { durationS: 999, pressureBar: 99 },
    { durationS: 999, pressureBar: 99 },
  ],
  rampDown: true,
  rampEndBar: 99,
  transition: 'fast',
  decliningTemp: true,
};
const LEAST: ShotTargets = {
  brewTempF: 0,
  ratio: 0,
  preInfusionS: 0,
  preInfusionBar: 0,
  fillFlowMlS: 0,
  infusion: [
    { durationS: 0, pressureBar: 0 },
    { durationS: 0, pressureBar: 0 },
  ],
  rampDown: false,
  rampEndBar: 0,
  transition: 'smooth',
  decliningTemp: false,
};

test('the same coffee always gets the same baseline', () => {
  assert.deepEqual(baselineFor(HI_FI), baselineFor({ ...HI_FI }));
});

test('every coffee gets a profile the machine accepts, whatever the model sends', () => {
  for (const roastLevel of ROASTS)
    for (const process of PROCESSES)
      for (const altitudeMasl of ALTITUDES) {
        const base = baselineFor({ roastLevel, process, altitudeMasl });
        const baseInfusions = base.stages.filter((st) => st.kind !== 'rampdown').length;
        const cases: [string, ShotTargets][] = [
          ['none', targetsOf(base)],
          ['most', MOST],
          ['least', LEAST],
          ['mixed', { ...MOST, preInfusionS: 0, infusion: [{ durationS: 999, pressureBar: 0 }] }],
          [
            'nulls',
            { ...MOST, preInfusionS: null, preInfusionBar: null, fillFlowMlS: null, infusion: [] },
          ],
        ];
        for (const [name, targets] of cases) {
          const where = `${roastLevel}/${process}/${altitudeMasl} ${name}`;
          const shot = applyTargets(base, targets);
          const check = es1ProfileSchema.safeParse(
            shotToProfile(shot, 'Any', 'Any coffee', (i) => `s${i}`),
          );
          assert.ok(check.success, `${where}: ${check.error?.issues[0]?.message}`);
          assert.equal(
            shot.stages.filter((st) => st.kind !== 'rampdown').length,
            baseInfusions,
            `${where}: phases stay the rules' own`,
          );
          assert.ok(
            Math.abs(total(shot) - total(base)) <= EDIT_LIMITS.totalS,
            `${where}: ${total(shot)} s against ${total(base)} s`,
          );
          const firstInfusion = shot.stages.findIndex((st) => st.kind === 'infusion');
          for (let i = firstInfusion + 1; i < shot.stages.length; i++) {
            const limit = Math.max(EDIT_LIMITS.lateStartS, startOf(base, i));
            assert.ok(startOf(shot, i) <= limit, `${where}: phase ${i} starts by ${limit} s`);
          }
        }
      }
});

test('the baseline sent back unchanged gives the baseline exactly as the rules made it', () => {
  for (const roastLevel of ROASTS)
    for (const process of PROCESSES) {
      const base = baselineFor({ roastLevel, process, altitudeMasl: null });
      assert.deepEqual(applyTargets(base, targetsOf(base)), base, `${roastLevel}/${process}`);
    }
});

test('the baseline reaches the model in the shape of its answer', () => {
  assert.deepEqual(targetsOf(baselineFor(LIGHT)), {
    brewTempF: 201,
    ratio: 2.5,
    preInfusionS: 10,
    preInfusionBar: 3,
    fillFlowMlS: 4.5,
    infusion: [{ durationS: 16, pressureBar: 9 }],
    rampDown: true,
    rampEndBar: 6,
    transition: 'smooth',
    decliningTemp: false,
  });
  const dark = targetsOf(baselineFor(DARK));
  assert.equal(dark.preInfusionS, null, 'no pre-infusion to edit');
  assert.equal(dark.rampEndBar, null, 'no ramp down to edit');
});

test('an answer far outside the limits is a misread, not an edit to clamp', () => {
  const base = baselineFor(HI_FI);
  assert.deepEqual(implausibleTargets(base, targetsOf(base)), []);
  // At twice a limit the answer still counts; the clamp brings it in.
  const bold = edit(base, { brewTempF: 194 + 2 * EDIT_LIMITS.tempF });
  assert.equal(bold.brewTempF, 194 + EDIT_LIMITS.tempF);
  assert.deepEqual(
    implausibleTargets(base, { ...targetsOf(base), brewTempF: 194 + 2 * EDIT_LIMITS.tempF }),
    [],
  );
  // Changes sent where values belong: "−1 °F" read as 1 °F, a 4 s change as a 4 s step.
  const asChanges: ShotTargets = {
    ...targetsOf(base),
    brewTempF: -1,
    ratio: 0,
    preInfusionS: 4,
    infusion: [
      { durationS: 0, pressureBar: 0 },
      { durationS: 4, pressureBar: -1 },
    ],
  };
  assert.deepEqual(implausibleTargets(base, asChanges), [
    "brewTempF -1 is far from the baseline's 194",
    "ratio 0 is far from the baseline's 2",
    "infusion[0].durationS 0 is far from the baseline's 10",
    "infusion[0].pressureBar 0 is far from the baseline's 8.5",
    "infusion[1].pressureBar -1 is far from the baseline's 7",
  ]);
  assert.deepEqual(implausibleTargets(base, { ...targetsOf(base), infusion: [] }), [
    "infusion has 0 steps, not the baseline's 2",
  ]);
});

test('lighter roasts run hotter, longer and at no shorter a ratio than darker ones', () => {
  const at = (roastLevel: (typeof ROASTS)[number]) =>
    baselineFor({ roastLevel, process: null, altitudeMasl: null });
  const order = ['light', 'medium-light', 'medium', 'medium-dark', 'dark'] as const;
  for (let i = 1; i < order.length; i++) {
    const lighter = at(order[i - 1]);
    const darker = at(order[i]);
    assert.ok(lighter.brewTempF > darker.brewTempF, `${order[i - 1]} hotter than ${order[i]}`);
    assert.ok(lighter.ratio >= darker.ratio, `${order[i - 1]} no shorter ratio than ${order[i]}`);
  }
  assert.ok(at('light').ratio > at('dark').ratio, 'light runs longer than dark');
  const { reasons: _unknown, ...unknown } = at(null);
  const { reasons: _medium, ...medium } = at('medium');
  assert.deepEqual(unknown, medium, 'an unknown roast starts from medium');
});

test("a medium roast starts from Fellow's own Medium roast split", () => {
  const fellow = STOCK_PROFILES.find((p) => p.name === 'Medium roast');
  assert.ok(fellow, "Fellow's Medium roast is among the stock profiles");
  const base = baselineFor({ roastLevel: 'medium', process: null, altitudeMasl: null });
  assert.deepEqual(
    base.stages.map((st) => [st.kind, st.durationS, st.pressureBar]),
    fellow.stages.map((st) => [st.kind, st.durationS, st.pressureBar]),
  );
  assert.equal(base.brewTempF, roundF(fellow.brewTempC));
});

test('a fragile process gets a slower, longer pre-infusion, even on a dark roast', () => {
  const dark = baselineFor({ roastLevel: 'dark', process: 'washed', altitudeMasl: null });
  const darkNatural = baselineFor({ roastLevel: 'dark', process: 'natural', altitudeMasl: null });
  assert.notEqual(dark.stages[0].kind, 'preinfusion');
  assert.equal(darkNatural.stages[0].kind, 'preinfusion');
  assert.ok(darkNatural.stages[0].flowLimitMlS < 4.5);
  assert.equal(darkNatural.brewTempF, dark.brewTempF - 1);
});

test('a longer pre-infusion leaves the later phases where the roast puts them', () => {
  // Where the first infusion step ends: the next phase starts there, or the shot's phases end.
  const firstStepEnd = (shot: BaselineShot) =>
    startOf(shot, shot.stages.findIndex((st) => st.kind === 'infusion') + 1);
  for (const roastLevel of ROASTS) {
    const plain = baselineFor({ roastLevel, process: null, altitudeMasl: null });
    const longest = baselineFor({ roastLevel, process: 'natural', altitudeMasl: 2200 });
    assert.equal(firstStepEnd(longest), firstStepEnd(plain), `${roastLevel}`);
    assert.ok(
      firstStepEnd(plain) <= EDIT_LIMITS.lateStartS,
      `${roastLevel}: ${firstStepEnd(plain)} s`,
    );
  }
});

test('altitude moves the temperature, and never past 201 °F', () => {
  const at = (altitudeMasl: number | null) =>
    baselineFor({ roastLevel: 'medium', process: null, altitudeMasl }).brewTempF;
  assert.equal(at(2200), at(null) + 1);
  assert.equal(at(900), at(null) - 1);
  assert.equal(
    baselineFor({ roastLevel: 'light', process: null, altitudeMasl: 2200 }).brewTempF,
    201,
  );
});

test('the model can move each setting only so far', () => {
  const base = baselineFor(HI_FI);
  const shot = edit(base, {
    brewTempF: 201,
    ratio: 1.1,
    preInfusionBar: 7,
    fillFlowMlS: 9,
    infusion: [{ durationS: 12, pressureBar: 3.5 }],
  });
  assert.equal(shot.brewTempF, base.brewTempF + EDIT_LIMITS.tempF);
  assert.equal(shot.ratio, base.ratio - EDIT_LIMITS.ratio);
  assert.equal(shot.stages[0].pressureBar, base.stages[0].pressureBar + 1);
  assert.equal(shot.stages[0].flowLimitMlS, EDIT_LIMITS.fillFlowMlS.max);
  assert.equal(shot.stages[1].pressureBar, base.stages[1].pressureBar - EDIT_LIMITS.stageBar);
  assert.deepEqual(shot.stages[2], base.stages[2], 'an infusion step left out is left alone');
});

test('a change lands on whole degrees and the half steps the Fellow app offers', () => {
  const base = baselineFor(HI_FI);
  assert.equal(edit(base, { brewTempF: 195.4 }).brewTempF, base.brewTempF + 1);
  assert.equal(edit(base, { ratio: 2.13 }).ratio, base.ratio, 'too small to reach the next step');
  assert.equal(edit(base, { ratio: 2.3 }).ratio, base.ratio + 0.5);
  assert.equal(edit(base, { ratio: 1.6 }).ratio, base.ratio - 0.5);
  // Halfway rounds away from the baseline both ways, so a change never moves one way only.
  assert.equal(edit(base, { ratio: 2.25 }).ratio, base.ratio + 0.5);
  assert.equal(edit(base, { ratio: 1.75 }).ratio, base.ratio - 0.5);
  assert.equal(edit(base, { ratio: 1.8 }).ratio, base.ratio);
  const bars = edit(base, {
    infusion: [
      { durationS: 12, pressureBar: 8.2 },
      { durationS: 10, pressureBar: 7 },
    ],
  });
  assert.equal(bars.stages[1].pressureBar, base.stages[1].pressureBar - 0.5);
  const hold = edit(base, { preInfusionBar: 2.4 });
  assert.equal(
    hold.stages[0].pressureBar,
    base.stages[0].pressureBar,
    'pre-infusion holds whole bar',
  );
});

test('a step-down stays a step down', () => {
  const base = baselineFor(HI_FI);
  const shot = edit(base, {
    infusion: [
      { durationS: 12, pressureBar: 7.5 },
      { durationS: 10, pressureBar: 8 },
    ],
  });
  assert.equal(shot.stages[1].pressureBar, 7.5);
  assert.equal(shot.stages[2].pressureBar, 7.5, 'raised no higher than the step before it');
});

test('lengthening never pushes a late phase past where a shot ends', () => {
  const base = baselineFor(LIGHT);
  assert.deepEqual(durations(base), [10, 16, 6]);
  // The ramp down would start at 34 s; the shot is usually over by 30.
  const longer = edit(base, { preInfusionS: 14, infusion: [{ durationS: 20, pressureBar: 9 }] });
  assert.equal(startOf(longer, 2), 30);
  // Shortening one phase makes room to lengthen another.
  const traded = edit(base, { preInfusionS: 6, infusion: [{ durationS: 20, pressureBar: 9 }] });
  assert.deepEqual(durations(traded), [6, 20, 6]);
});

test('a shot stays within 6 s of the baseline, trimmed or grown at the end', () => {
  const base = baselineFor(HI_FI);
  assert.deepEqual(durations(base), [8, 10, 10]);
  const longer = edit(base, {
    preInfusionS: 12,
    infusion: [
      { durationS: 14, pressureBar: 8.5 },
      { durationS: 14, pressureBar: 7 },
    ],
  });
  assert.deepEqual(durations(longer), [12, 12, 10]);
  const shorter = edit(base, {
    preInfusionS: 4,
    infusion: [
      { durationS: 6, pressureBar: 8.5 },
      { durationS: 6, pressureBar: 7 },
    ],
  });
  assert.deepEqual(durations(shorter), [4, 6, 12]);
});

test('the model can add or remove the ramp down, ending below the pressure before it', () => {
  const dark = baselineFor(DARK);
  const added = edit(dark, { rampDown: true, rampEndBar: 7 });
  const ramp = added.stages.at(-1);
  assert.equal(ramp?.kind, 'rampdown');
  assert.equal(ramp?.pressureBar, 6.5);
  assert.equal(ramp?.endPressureBar, 6, 'half a bar under the 6.5 bar it starts from');
  const light = baselineFor(LIGHT);
  const removed = edit(light, { rampDown: false });
  assert.ok(removed.stages.every((st) => st.kind !== 'rampdown'));
  assert.equal(edit(light, { rampEndBar: 2 }).stages.at(-1)?.endPressureBar, 5);
});

test('edits never add a pre-infusion the rules left out', () => {
  const dark = baselineFor(DARK);
  const shot = edit(dark, { preInfusionS: 6, preInfusionBar: 2, fillFlowMlS: 3 });
  assert.deepEqual(shot.stages, dark.stages);
});

test('transitions and declining temperature reach the profile', () => {
  const base = baselineFor(HI_FI);
  const plain = shotToProfile(base, '', 'Hi-Fi', (i) => `s${i}`);
  assert.equal(plain.transition, 'smooth');
  assert.equal(plain.decliningTemp, false);
  const shot = edit(base, { transition: 'fast', decliningTemp: true });
  const p = shotToProfile(shot, '', 'Hi-Fi', (i) => `s${i}`);
  assert.equal(p.transition, 'fast');
  assert.equal(p.decliningTemp, true);
});

test('a changed temperature is listed in the unit asked for', () => {
  const base = baselineFor(LIGHT);
  const shot = edit(base, { brewTempF: 199 });
  assert.deepEqual(describeEdits(base, shot, 'C'), ['Temperature 94 → 93 °C']);
});

test('the changes are listed in plain words, and none when nothing moved', () => {
  const base = baselineFor(LIGHT);
  assert.deepEqual(describeEdits(base, applyTargets(base, targetsOf(base))), []);
  const shot = edit(base, {
    brewTempF: 199,
    preInfusionS: 8,
    rampDown: false,
    decliningTemp: true,
  });
  assert.deepEqual(describeEdits(base, shot), [
    'Temperature 201 → 199 °F',
    'Pre-infusion 10 → 8 s',
    // Without the ramp the shot fell more than 6 s short, so its last phase grew by 2.
    'Infusion 16 → 18 s',
    'Ramp down removed',
    'Declining temperature on',
  ]);
});

test('every baseline ratio is one the Fellow app can show', () => {
  for (const roastLevel of ROASTS) {
    const { ratio } = baselineFor({ roastLevel, process: null, altitudeMasl: null });
    assert.equal(ratio, snapRatio(ratio), `${roastLevel}: 1:${ratio}`);
  }
});

test('ratios snap to half steps within 1:1 to 1:5', () => {
  assert.equal(snapRatio(2.3), 2.5);
  assert.equal(snapRatio(2.2), 2);
  assert.equal(snapRatio(1.8), 2);
  assert.equal(snapRatio(0.4), ES1_LIMITS.ratio.min);
  assert.equal(snapRatio(6), ES1_LIMITS.ratio.max);
});

test('the profile stores Celsius for the Fahrenheit it was worked out in', () => {
  const base = baselineFor({ roastLevel: 'light', process: 'washed', altitudeMasl: null });
  const p = shotToProfile(base, '', 'Guji Hambela', (i) => `s${i}`);
  assert.equal(roundF(p.brewTempC), 201);
  assert.ok(Math.abs(p.brewTempC - 93.888) < 0.01, `got ${p.brewTempC}`);
  assert.equal(p.stages[0].id, 's0', 'every stage gets an id the editor can key on');
});

test('a suggested profile is named for its coffee and its curve, not by the model', () => {
  const p = shotToProfile(baselineFor(HI_FI), '', '  Hi-Fi   Espresso ', (i) => `s${i}`);
  assert.equal(p.name, 'Hi-Fi Espresso - Stepped down');
});

test('every roast names its curve differently', () => {
  const shapes = ROASTS.filter((r) => r !== null).map(
    (roastLevel) => baselineFor({ roastLevel, process: null, altitudeMasl: null }).shape,
  );
  assert.equal(new Set(shapes).size, shapes.length);
});

test('a long coffee name is cut to fit, and the curve keeps its place', () => {
  const long = 'Finca El Paraíso Lychee Thermal Shock Double Anaerobic Castillo Microlot';
  const name = profileNameFor(long, 'Stepped down');
  // A space left at the cut is trimmed before the dots, so it can land a character short.
  assert.ok(name.length <= 50 && name.length >= 48, `${name.length}: ${name}`);
  assert.ok(name.endsWith('... - Stepped down'), name);
  const p = shotToProfile(baselineFor(HI_FI), '', long, (i) => `s${i}`);
  assert.equal(es1ProfileSchema.safeParse(p).success, true, 'still a valid profile');
});

test('a copy keeps its suffix and still fits the profile limit', () => {
  const name = 'Finca El Paraiso Lychee Thermal Shock Double Anaer';
  assert.equal(name.length, 50);
  const copy = fitProfileName(name, ' (copy)');
  assert.ok(copy.length <= 50, `${copy.length}: ${copy}`);
  assert.ok(copy.endsWith('... (copy)'), copy);
  assert.equal(fitProfileName('Lever', ' (copy)'), 'Lever (copy)');
});

test('profile names clash whatever their case or outer spaces', () => {
  assert.equal(sameProfileName('Medium roast', ' Medium roast '), true);
  assert.equal(sameProfileName('Medium Roast', 'Medium roast'), true);
  assert.equal(sameProfileName('Medium Roast', 'Medium roast copy'), false);
});

test('a clashing profile name gets Fellow-style copy suffixes, and still fits', () => {
  assert.equal(uniqueProfileName('Lever', ['Classic']), 'Lever');
  assert.equal(uniqueProfileName('Lever', ['Lever']), 'Lever copy');
  assert.equal(uniqueProfileName('Lever', ['Lever', 'Lever copy']), 'Lever copy 2');
  assert.equal(uniqueProfileName('Lever', ['lever']), 'Lever copy');
  assert.equal(uniqueProfileName('Lever', ['lever', 'LEVER COPY']), 'Lever copy 2');
  // A free name is kept as given, so an import still matches the machine.
  assert.equal(uniqueProfileName(' Big  Lever ', []), 'Big  Lever');
  const long = 'Finca El Paraiso Lychee Thermal Shock Double Anaer';
  const copy = uniqueProfileName(long, [long]);
  assert.ok(copy.length <= 50 && copy.endsWith('... copy'), copy);
});

test('a suggestion request may name a flavor goal, and only a known one', () => {
  assert.equal(suggestProfileRequestSchema.safeParse({}).success, true);
  assert.equal(suggestProfileRequestSchema.safeParse({ goal: 'body' }).success, true);
  assert.equal(suggestProfileRequestSchema.safeParse({ goal: 'crema' }).success, false);
});

test('the extraction schema keeps unstated fields null rather than inventing them', () => {
  const parsed = coffeeExtractionSchema.safeParse({
    name: 'Guji Uraga',
    roaster: 'Onyx',
    origin: 'Ethiopia',
    region: null,
    producer: null,
    varietal: null,
    process: null,
    roastLevel: null,
    altitudeMasl: null,
    roastDate: null,
    tastingNotes: ['peach', 'jasmine'],
    notFound: ['region', 'producer', 'varietal', 'process', 'roastLevel', 'altitudeMasl'],
    derived: [],
  });
  assert.equal(parsed.success, true);
  assert.equal(parsed.success && parsed.data.process, null);
  assert.equal(parsed.success && parsed.data.notFound.length, 6);
});

test('anything filled from knowledge rather than the page must be declared', () => {
  // The page never names the country, so the completion must be reported as derived.
  const parsed = coffeeExtractionSchema.safeParse({
    name: 'Outpost Coffee',
    roaster: 'PERC COFFEE',
    origin: 'Colombia',
    region: 'San Adolfo, Huila',
    producer: 'Jhon Rodriguez',
    varietal: 'Caturra',
    process: 'washed',
    roastLevel: null,
    altitudeMasl: 1700,
    roastDate: null,
    tastingNotes: ['graham cracker', 'marshmallow'],
    notFound: ['roastLevel'],
    derived: ['origin'],
  });
  assert.equal(parsed.success, true);
  assert.deepEqual(parsed.success && parsed.data.derived, ['origin']);
});

test('the extraction schema rejects a process the app cannot store', () => {
  const bad = coffeeExtractionSchema.safeParse({
    name: 'x',
    roaster: 'y',
    origin: null,
    region: null,
    producer: null,
    varietal: null,
    process: 'carbonic-maceration-double-fermented',
    roastLevel: null,
    altitudeMasl: null,
    tastingNotes: [],
    notFound: [],
    derived: [],
  });
  assert.equal(bad.success, false);
});

// The ES1 editor is narrower than storage: toggled pre-infusion and ramp, flat infusion steps.
const SHOT = {
  preInfusion: { id: 'p1', durationS: 12, pressureBar: 3, flowLimitMlS: 4 },
  infusions: [
    { id: 'i1', durationS: 10, pressureBar: 9 },
    { id: 'i2', durationS: 10, pressureBar: 6 },
  ],
  rampDown: { id: 'r1', durationS: 5, endPressureBar: 3 },
};

test('a shot builds into stages in the order the machine runs them', () => {
  const stages = buildStages(SHOT);
  assert.deepEqual(
    stages.map((s) => s.kind),
    ['preinfusion', 'infusion', 'infusion', 'rampdown'],
  );
  assert.deepEqual(
    stages.map((s) => s.label),
    ['Pre-infusion', 'Infusion 1', 'Infusion 2', 'Ramp down'],
  );
});

test('every infusion step is flat — a curve is made of steps, not slopes', () => {
  for (const s of buildStages(SHOT).filter((x) => x.kind === 'infusion')) {
    assert.equal(s.pressureBar, s.endPressureBar, `${s.label} sloped`);
  }
});

test('the ramp-down starts where the last infusion ended', () => {
  const ramp = buildStages(SHOT).find((s) => s.kind === 'rampdown')!;
  assert.equal(ramp.pressureBar, 6, 'derived from the final infusion, not entered');
  assert.equal(ramp.endPressureBar, 3);
});

test('splitting and rebuilding is lossless', () => {
  const stages = buildStages(SHOT);
  assert.deepEqual(buildStages(splitStages(stages)), stages);
});

test('both optional phases can be off, leaving a bare infusion', () => {
  const stages = buildStages({ ...SHOT, preInfusion: null, rampDown: null });
  assert.deepEqual(
    stages.map((s) => s.kind),
    ['infusion', 'infusion'],
  );
  assert.equal(es1ProfileSchema.safeParse({ ...GOOD_PROFILE, stages }).success, true);
});

test('a profile that arrives with no infusion is still editable', () => {
  // A hand-edited or imported profile may have no stages and must still produce a form.
  const shot = splitStages([]);
  assert.equal(shot.infusions.length, 1);
  assert.equal(shot.preInfusion, null);
});

test('a single infusion is labelled without a number', () => {
  const stages = buildStages({ ...SHOT, infusions: [SHOT.infusions[0]] });
  assert.equal(stages.find((s) => s.kind === 'infusion')!.label, 'Infusion');
});

test('pre-infusion, infusion and ramp-down steps each run up to 120s, as the Fellow app allows', () => {
  const stages = buildStages(SHOT);
  const at = (kind: StageKind, durationS: number) =>
    es1StageSchema.safeParse({ ...stages.find((s) => s.kind === kind)!, durationS }).success;
  for (const kind of ['preinfusion', 'infusion', 'rampdown'] as const) {
    assert.equal(at(kind, 120), true, `${kind} at 120s`);
    assert.equal(at(kind, 121), false, `${kind} at 121s`);
    assert.equal(at(kind, 0), false, `${kind} at 0s`);
  }
});

test('a profile transition is smooth or fast, and may be absent on older profiles', () => {
  const at = (transition?: unknown) =>
    es1ProfileSchema.safeParse({
      ...GOOD_PROFILE,
      ...(transition === undefined ? {} : { transition }),
      stages: [
        {
          id: 's',
          kind: 'infusion',
          durationS: 25,
          pressureBar: 9,
          endPressureBar: 9,
          flowLimitMlS: 4.5,
        },
      ],
    });
  assert.equal(at('smooth').data?.transition, 'smooth');
  assert.equal(at('fast').data?.transition, 'fast');
  assert.equal(at().success, true, 'saved before transitions were editable');
  assert.equal(at('instant').success, false);
  assert.equal(DEFAULT_TRANSITION, 'smooth');
});

const GOOD_PROFILE = { id: 'p', name: 'x', doseG: 18, ratio: 2, brewTempC: 93, stages: [] };

test('pre-infusion holds whole bar, as Fellow insists; infusion steps may not', () => {
  const stage = (kind: 'preinfusion' | 'infusion', bar: number) => ({
    id: kind,
    kind,
    durationS: 6,
    pressureBar: bar,
    endPressureBar: bar,
    flowLimitMlS: 4.5,
  });
  const at = (pre: number) =>
    es1ProfileSchema.safeParse({
      ...GOOD_PROFILE,
      stages: [stage('preinfusion', pre), stage('infusion', 8.5)],
    });
  assert.equal(at(2).success, true);
  // Fellow, 2026-10-29: 400 "preInfusionHoldPressure must be an integer number".
  const refused = at(2.5);
  assert.equal(refused.success, false);
  assert.deepEqual(refused.error?.issues[0]?.path, ['stages', 0, 'pressureBar']);
});

test('a profile ratio runs 1:1 to 1:5, and older in-between ratios still save', () => {
  const at = (ratio: number) =>
    es1ProfileSchema.safeParse({
      ...GOOD_PROFILE,
      ratio,
      stages: [
        {
          id: 's',
          kind: 'infusion',
          durationS: 25,
          pressureBar: 9,
          endPressureBar: 9,
          flowLimitMlS: 4.5,
        },
      ],
    }).success;
  // The machine offers 1:5, so a 1:5 profile must save.
  assert.equal(at(5), true);
  assert.equal(at(1), true);
  assert.equal(at(2.7), true, 'saved before the 0.5 step');
  assert.equal(at(5.5), false);
  assert.equal(at(0.5), false);
});

test('a profile dose runs 6 to 30 g, as the Fellow app allows', () => {
  const at = (doseG: number) =>
    es1ProfileSchema.safeParse({
      ...GOOD_PROFILE,
      doseG,
      stages: [
        {
          id: 's',
          kind: 'infusion',
          durationS: 25,
          pressureBar: 9,
          endPressureBar: 9,
          flowLimitMlS: 4.5,
        },
      ],
    }).success;
  assert.equal(at(6), true);
  assert.equal(at(30), true);
  assert.equal(at(5.9), false);
  assert.equal(at(30.1), false);
});

test('the Fellow opt-in takes an explicit yes and nothing looser', () => {
  assert.equal(fellowOptInSchema.safeParse({ accept: true }).success, true);
  for (const body of [{}, { accept: false }, { accept: 'true' }, { accept: 1 }, null]) {
    assert.equal(fellowOptInSchema.safeParse(body).success, false, JSON.stringify(body));
  }
});

test('account update trims names and lets both be empty', () => {
  assert.deepEqual(accountUpdateSchema.parse({ firstName: '  Ada ', lastName: ' Lovelace ' }), {
    firstName: 'Ada',
    lastName: 'Lovelace',
  });
  assert.deepEqual(accountUpdateSchema.parse({ firstName: 'Ada', lastName: '' }), {
    firstName: 'Ada',
    lastName: '',
  });
  assert.deepEqual(accountUpdateSchema.parse({ firstName: '   ', lastName: '' }), {
    firstName: '',
    lastName: '',
  });
  assert.equal(accountUpdateSchema.safeParse({ firstName: 'Ada' }).success, false);
  assert.equal(
    accountUpdateSchema.safeParse({ firstName: 'A'.repeat(257), lastName: '' }).success,
    false,
  );
});

test('every recommendation maps onto a real spec, and grinders onto their own', () => {
  for (const r of RECOMMENDED_MACHINES) {
    assert.equal(r.kind, 'machine');
    assert.ok(
      BUILT_IN_MACHINES.some((m) => m.id === r.builtInId),
      `${r.id}: no machine spec ${r.builtInId}`,
    );
  }
  for (const r of RECOMMENDED_GRINDERS) {
    assert.equal(r.kind, 'grinder');
    assert.equal(r.builtInId, r.id, `${r.id} should point at its own grinder spec`);
    assert.ok(GRINDERS_BY_ID[r.builtInId!], `${r.id}: no grinder spec`);
  }
});

test('a machine only pairs with grinders the guide actually lists', () => {
  for (const r of RECOMMENDED_MACHINES) {
    for (const pid of r.pairsWith ?? []) {
      assert.equal(
        RECOMMENDATIONS_BY_ID[pid]?.kind,
        'grinder',
        `${r.id} pairs with unknown ${pid}`,
      );
    }
  }
});

test('sortByPrice orders both ways, keeps ties stable, and leaves the input alone', () => {
  const list = [
    { id: 'b', priceUsd: 200 },
    { id: 'a', priceUsd: 100 },
    { id: 'c', priceUsd: 200 },
  ];
  assert.deepEqual(
    sortByPrice(list, 'asc').map((x) => x.id),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    sortByPrice(list, 'desc').map((x) => x.id),
    ['b', 'c', 'a'],
  );
  assert.deepEqual(
    list.map((x) => x.id),
    ['b', 'a', 'c'],
  );
});

test('price tiers use separate bands for machines and grinders', () => {
  assert.equal(priceTier({ kind: 'machine', priceUsd: 450 }), '$');
  assert.equal(priceTier({ kind: 'machine', priceUsd: 900 }), '$$');
  assert.equal(priceTier({ kind: 'machine', priceUsd: 1500 }), '$$$');
  assert.equal(priceTier({ kind: 'grinder', priceUsd: 100 }), '$');
  assert.equal(priceTier({ kind: 'grinder', priceUsd: 200 }), '$$');
  assert.equal(priceTier({ kind: 'grinder', priceUsd: 400 }), '$$$');
});

test('peak pressure is the highest point of any stage, start or end', () => {
  const stages = [
    makeStage('preinfusion', { pressureBar: 3, endPressureBar: 3 }),
    makeStage('infusion', { pressureBar: 6, endPressureBar: 9.2 }),
    makeStage('rampdown', { pressureBar: 9, endPressureBar: 5 }),
  ];
  assert.equal(peakPressureBar({ stages }), 9.2);
  assert.equal(peakPressureBar({ stages: [] }), null);
});

test('a coffee is dialed in at three shots rated four stars or better', () => {
  assert.equal(isDialedIn(2), false);
  assert.equal(isDialedIn(3), true);
  assert.equal(isDialedIn(0), false);
  assert.equal(isDialedIn(undefined), false);
  assert.equal(isDialedIn(null), false);
});

test('a shot may run as long as its steps allow, past the old 180 s guess', () => {
  // Seen in the Fellow app, 2026-11-30: a profile targeting 361 s.
  const stages = buildStages({
    preInfusion: { id: 'p', durationS: 120, pressureBar: 3, flowLimitMlS: 4 },
    infusions: [
      { id: 'i1', durationS: 120, pressureBar: 9 },
      { id: 'i2', durationS: 1, pressureBar: 9 },
    ],
    rampDown: { id: 'r', durationS: 120, endPressureBar: 3 },
  });
  assert.equal(totalDurationS({ stages }), 361);
  assert.equal(es1ProfileSchema.safeParse({ ...GOOD_PROFILE, stages }).success, true);

  // Every stage at its longest still fits.
  assert.equal(
    ES1_LIMITS.totalDurationS.max,
    ES1_LIMITS.preInfusion.durationS.max +
      (ES1_LIMITS.stages.max - 1) * ES1_LIMITS.stageDurationS.max,
  );
});

test('a shot logged straight off the longest profile still saves', () => {
  const at = (shotTimeS: number) =>
    shotInputSchema.safeParse({ doseG: 6, yieldG: 30, shotTimeS }).success;
  // The simple shot form sends the profile's total time as the shot time.
  assert.equal(at(361), true, 'the 361 s profile seen in the Fellow app');
  assert.equal(at(ES1_LIMITS.totalDurationS.max), true);
  assert.equal(at(ES1_LIMITS.totalDurationS.max + 1), false);
});

test('a saved profile keeps its grind size, so a push does not send the default', () => {
  const at = (grindSize?: number) =>
    es1ProfileSchema.safeParse({
      ...GOOD_PROFILE,
      ...(grindSize === undefined ? {} : { grindSize }),
      stages: [
        {
          id: 's',
          kind: 'infusion',
          durationS: 25,
          pressureBar: 9,
          endPressureBar: 9,
          flowLimitMlS: 4.5,
        },
      ],
    });
  // Every factory profile carries 0, which is falsy and easy to lose.
  assert.equal(at(0).data?.grindSize, 0);
  assert.equal(at(1.5).data?.grindSize, 1.5);
  assert.equal(at().success, true, 'authored here, with none');
  assert.equal(at(Infinity).success, false);
});

test('a profile declining temperature is on or off, and may be absent on older profiles', () => {
  const at = (decliningTemp?: unknown) =>
    es1ProfileSchema.safeParse({
      ...GOOD_PROFILE,
      ...(decliningTemp === undefined ? {} : { decliningTemp }),
      stages: [
        {
          id: 's',
          kind: 'infusion',
          durationS: 25,
          pressureBar: 9,
          endPressureBar: 9,
          flowLimitMlS: 4.5,
        },
      ],
    });
  assert.equal(at(true).data?.decliningTemp, true);
  assert.equal(at(false).data?.decliningTemp, false);
  assert.equal(at().success, true, 'saved before it was editable');
  assert.equal(at('on').success, false, 'the wire spelling stays on the wire');
});

test('a coffee refuses a roast date that has not happened yet', () => {
  const at = (roastDate: string | null) =>
    coffeeInputSchema.safeParse({ name: 'Guji', roaster: 'Onyx', roastDate });
  const day = (ahead: number) => new Date(Date.now() + ahead * 86400_000).toISOString();
  assert.equal(
    at(day(7).slice(0, 10)).error?.issues[0]?.message,
    "Roast date can't be in the future",
  );
  assert.equal(at(day(7)).success, false, 'a timestamp ahead is ahead too');
  assert.equal(at(day(0).slice(0, 10)).success, true);
  assert.equal(at(day(-7).slice(0, 10)).success, true);
  assert.equal(at(null).success, true);
  assert.equal(at('last Tuesday').success, true, 'older coffees may hold free text');
});

test('a new bag takes a roast date as a plain date, or none', () => {
  assert.equal(newBagSchema.safeParse({ roastDate: '2026-12-01' }).success, true);
  assert.equal(newBagSchema.safeParse({ roastDate: null }).success, true);
  assert.equal(newBagSchema.safeParse({}).success, true, 'the bag may not say');
  assert.equal(newBagSchema.safeParse({ roastDate: 'last Tuesday' }).success, false);
  assert.equal(newBagSchema.safeParse({ roastDate: '2026-12-01T00:00:00Z' }).success, false);
});

test('a new bag refuses a date that does not exist, or has not happened yet', () => {
  assert.equal(newBagSchema.safeParse({ roastDate: '2026-02-31' }).success, false);
  assert.equal(newBagSchema.safeParse({ roastDate: '2026-13-01' }).success, false);
  const inAWeek = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
  assert.equal(newBagSchema.safeParse({ roastDate: inAWeek }).success, false);
  const today = new Date().toISOString().slice(0, 10);
  assert.equal(newBagSchema.safeParse({ roastDate: today }).success, true);
});

test('a new bag is a roast date or a spare being opened, never both', () => {
  assert.equal(newBagSchema.safeParse({ spareId: 'spr_1' }).success, true);
  assert.equal(
    newBagSchema.safeParse({ spareId: 'spr_1', thawedOn: '2026-12-01' }).success,
    true,
    'a frozen spare comes out as it is opened',
  );
  const both = newBagSchema.safeParse({ spareId: 'spr_1', roastDate: '2026-12-01' });
  assert.equal(both.success, false);
  assert.equal(both.error?.issues[0]?.message, 'A spare bag keeps its own roast date');
  assert.equal(newBagSchema.safeParse({ spareId: '' }).success, false);
});

test('a spare bag may have a roast date and a freeze date, the freeze no earlier', () => {
  assert.equal(spareBagSchema.safeParse({}).success, true, 'the bag may not say');
  assert.equal(
    spareBagSchema.safeParse({ roastDate: '2026-12-01', frozenOn: '2026-12-01' }).success,
    true,
  );
  assert.equal(spareBagSchema.safeParse({ frozenOn: '2026-12-01' }).success, true);
  const early = spareBagSchema.safeParse({ roastDate: '2026-12-02', frozenOn: '2026-12-01' });
  assert.equal(early.success, false);
  assert.equal(early.error?.issues[0]?.message, "Freeze date can't be before the roast date");
  const inAWeek = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
  assert.equal(spareBagSchema.safeParse({ frozenOn: inAWeek }).success, false);
});

test('freezer dates are real days, required, and not in the future', () => {
  assert.equal(freezeBagSchema.safeParse({ frozenOn: '2026-12-01' }).success, true);
  assert.equal(freezeBagSchema.safeParse({}).success, false, 'the client sends today by default');
  assert.equal(freezeBagSchema.safeParse({ frozenOn: '2026-02-31' }).success, false);
  const inAWeek = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
  const future = freezeBagSchema.safeParse({ frozenOn: inAWeek });
  assert.match(future.error?.issues[0]?.message ?? '', /Freeze date can't be in the future/);
});

test('a freezer correction comes out no earlier than it went in, or is still in', () => {
  const ok = (frozenOn: string, thawedOn: string | null) =>
    freezerStintSchema.safeParse({ frozenOn, thawedOn }).success;
  assert.equal(ok('2026-11-01', '2026-11-20'), true);
  assert.equal(ok('2026-11-01', '2026-11-01'), true, 'out the same day');
  assert.equal(ok('2026-11-01', null), true, 'back in the freezer');
  const early = freezerStintSchema.safeParse({ frozenOn: '2026-11-20', thawedOn: '2026-11-01' });
  assert.match(early.error?.issues[0]?.message ?? '', /before the freeze date/);
});

test('a pour names its drink before its pattern, and can be cleared', () => {
  assert.ok(pourInputSchema.safeParse({ milkDrink: 'cortado', latteArt: 'heart' }).success);
  assert.ok(pourInputSchema.safeParse({ milkDrink: 'latte', latteArt: null }).success);
  assert.ok(pourInputSchema.safeParse({ milkDrink: null, latteArt: null }).success);
  const patternOnly = pourInputSchema.safeParse({ milkDrink: null, latteArt: 'tulip' });
  assert.equal(patternOnly.success, false);
  assert.match(patternOnly.error?.issues[0]?.message ?? '', /drink before the pattern/);
  assert.equal(pourInputSchema.safeParse({ milkDrink: 'mocha', latteArt: null }).success, false);
});

test('a roaster name saves up to its limit, and is refused past it', () => {
  const stock = STOCK_PROFILES[0]!;
  const input = (roasterName: string) => ({
    name: stock.name,
    profile: { ...stock, id: 'prf_1', roasterName },
  });
  const ok = brewProfileInputSchema.safeParse(input('x'.repeat(PROFILE_ROASTER_MAX)));
  assert.ok(ok.success);
  assert.equal(ok.data.profile.roasterName, 'x'.repeat(PROFILE_ROASTER_MAX));
  assert.equal(
    brewProfileInputSchema.safeParse(input('x'.repeat(PROFILE_ROASTER_MAX + 1))).success,
    false,
  );
});

test("a new shot takes a scale's curve within limits, and an edit takes none", () => {
  const shot = { doseG: 18, yieldG: 36, shotTimeS: 29 };
  const curve = { stepS: 0.25, pourS: 22, weightsG: [0, 18, 36] };
  const takes = (over: object) =>
    newShotSchema.safeParse({ ...shot, curve: { ...curve, ...over } }).success;
  assert.equal(newShotSchema.safeParse(shot).success, true);
  assert.equal(takes({}), true);
  // Three minutes, both ends included.
  assert.equal(takes({ weightsG: Array(721).fill(1) }), true);
  assert.equal(takes({ weightsG: Array(722).fill(1) }), false);
  assert.equal(takes({ weightsG: [0, -1] }), false);
  assert.equal(takes({ weightsG: [0, '36'] }), false);
  assert.equal(takes({ stepS: 0 }), false);
  assert.equal(takes({ pourS: 181 }), false);
  assert.equal('curve' in shotInputSchema.parse({ ...shot, curve }), false);
});
