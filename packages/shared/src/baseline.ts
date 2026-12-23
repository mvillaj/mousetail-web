// Rules, not the model, set the baseline so a coffee always gets the same curve. Anchored on Fellow's roast profiles.

import {
  DEFAULT_TRANSITION,
  ES1_LIMITS,
  snapRatio,
  type Es1Stage,
  type Transition,
} from './es1.ts';
import { formatRatio } from './dialin.ts';
import { DEFAULT_TEMP_UNIT, fToC, formatTemp, shownTemp, type TempUnit } from './temp.ts';
import type { Process, RoastLevel } from './types.ts';

export interface CoffeeTraits {
  roastLevel: RoastLevel | null;
  process: Process | null;
  altitudeMasl: number | null;
}

export type BaselineStage = Omit<Es1Stage, 'id'>;

export interface BaselineShot {
  brewTempF: number;
  doseG: number;
  ratio: number;
  stages: BaselineStage[];
  transition: Transition;
  decliningTemp: boolean;
  // A few words for the curve, which the profile's name carries after the coffee's.
  shape: string;
  // What each rule did, in plain words. Handed to the model to explain from.
  reasons: string[];
}

// Every captured profile uses 18 g, and so does every suggestion.
const DOSE_G = 18;

// 201 °F is 93.9 °C, the hottest whole degree under the machine's 94 °C.
const MAX_TEMP_F = 201;

// Pre-infusion fill flow, unless the process calls for a gentler one.
const FILL_FLOW = 4.5;

interface RoastRule {
  shape: string;
  tempF: number;
  ratio: number;
  // Pre-infusion seconds at `preBar`; 0 for none.
  preS: number;
  // Whole bar: Fellow refuses a fractional pre-infusion hold.
  preBar: number;
  // Flat infusion steps, in order, as [seconds, bar].
  steps: [number, number][];
  // A closing ramp as [seconds, end bar], or null.
  ramp: [number, number] | null;
}

const ROAST: Record<RoastLevel, RoastRule> = {
  light: {
    shape: 'Long & hot',
    tempF: 201,
    ratio: 2.5,
    preS: 10,
    preBar: 3,
    // The ramp down starts at 26 s, near Fellow's Light Roast's 25 s, so it runs before the yield.
    steps: [[16, 9]],
    ramp: [6, 6],
  },
  'medium-light': {
    shape: 'Soft landing',
    tempF: 199,
    ratio: 2.5,
    preS: 8,
    preBar: 3,
    // The ramp down starts at 28 s, before most shots reach their yield.
    steps: [[20, 9]],
    ramp: [5, 6],
  },
  medium: {
    shape: 'Classic 9 bar',
    tempF: 198,
    ratio: 2.0,
    // Fellow's own Medium Roast split: 5 s pre-infusion, then 25 s at 9 bar.
    preS: 5,
    preBar: 3,
    steps: [[25, 9]],
    ramp: null,
  },
  'medium-dark': {
    shape: 'Stepped down',
    tempF: 196,
    ratio: 2.0,
    preS: 6,
    // Whole bar (Fellow refuses 2.5), and gentler than medium's 3.
    preBar: 2,
    steps: [
      [12, 8.5],
      [10, 7],
    ],
    ramp: null,
  },
  dark: {
    shape: 'Cool step-down',
    tempF: 194,
    ratio: 2.0,
    preS: 0,
    preBar: 0,
    steps: [
      [14, 8],
      [12, 6.5],
    ],
    ramp: null,
  },
};

// Processes that drink fast and channel easily: wet the puck slower and longer.
const FRAGILE: Process[] = ['natural', 'anaerobic', 'experimental'];

// At or above this the beans are dense enough to take more heat.
const DENSE_MASL = 1800;
// At or below this they are soft enough to want less.
const SOFT_MASL = 1200;

export function baselineFor(c: CoffeeTraits): BaselineShot {
  const roast = c.roastLevel ?? 'medium';
  const rule = ROAST[roast];
  const reasons = [
    c.roastLevel
      ? `${roast} roast: ${rule.tempF} °F at ${formatRatio(rule.ratio)}, the shape for that roast.`
      : `Roast level unknown, so it starts from the medium shape: ${rule.tempF} °F at ${formatRatio(rule.ratio)}.`,
  ];

  let tempF = rule.tempF;
  let preS = rule.preS;
  let preBar = rule.preBar;
  let fillFlow = FILL_FLOW;

  if (c.process && FRAGILE.includes(c.process)) {
    tempF -= 1;
    // A dark roast has no pre-infusion to lengthen, so it gets a short one.
    preS = preS ? preS + 2 : 4;
    preBar = preBar || 2;
    fillFlow = 3.5;
    reasons.push(
      `${c.process} process: 1 °F cooler, and a longer, slower pre-infusion so a fast-drinking puck wets evenly.`,
    );
  }

  if (c.altitudeMasl != null && c.altitudeMasl >= DENSE_MASL) {
    tempF += 1;
    if (preS) preS += 2;
    reasons.push(
      `Grown at ${c.altitudeMasl} masl, so dense: 1 °F hotter and a longer pre-infusion.`,
    );
  } else if (c.altitudeMasl != null && c.altitudeMasl <= SOFT_MASL) {
    tempF -= 1;
    reasons.push(`Grown at ${c.altitudeMasl} masl, so soft: 1 °F cooler.`);
  }

  const stages: BaselineStage[] = [];
  if (preS) {
    stages.push({
      kind: 'preinfusion',
      label: 'Pre-infusion',
      durationS: preS,
      pressureBar: preBar,
      endPressureBar: preBar,
      flowLimitMlS: fillFlow,
    });
  }
  // Added pre-infusion comes out of the first step, so later phases start when the rule says.
  const added = preS - rule.preS;
  if (added > 0) {
    reasons.push(
      `The extra ${added} s of pre-infusion comes out of the first infusion step, so the shot's timing holds.`,
    );
  }
  rule.steps.forEach(([ruleS, bar], i) => {
    const durationS = i === 0 ? ruleS - added : ruleS;
    stages.push({
      kind: 'infusion',
      label: i === 0 ? 'Infusion' : 'Step down',
      durationS,
      pressureBar: bar,
      endPressureBar: bar,
      flowLimitMlS: FILL_FLOW,
    });
  });
  if (rule.ramp) {
    const from = rule.steps.at(-1)![1];
    stages.push({
      kind: 'rampdown',
      label: 'Ramp down',
      durationS: rule.ramp[0],
      pressureBar: from,
      endPressureBar: rule.ramp[1],
      flowLimitMlS: FILL_FLOW,
    });
  }

  return {
    brewTempF: Math.min(MAX_TEMP_F, tempF),
    doseG: DOSE_G,
    ratio: rule.ratio,
    stages,
    transition: DEFAULT_TRANSITION,
    decliningTemp: false,
    shape: rule.shape,
    reasons,
  };
}

// How far the model may move the baseline, either way. The phases stay the rules' own, bar the ramp down.
export const EDIT_LIMITS = {
  tempF: 3,
  ratio: ES1_LIMITS.ratio.step,
  preInfusionS: 4,
  preInfusionBar: 1,
  fillFlowMlS: { min: 3, max: 5 },
  stageS: 4,
  stageBar: 1,
  rampEndBar: { min: 5, max: 7 },
  // Of the whole shot, against the baseline's.
  totalS: 6,
  // A shot ends at its target yield, so a phase that starts later often never runs.
  lateStartS: 30,
} as const;

const DEFAULT_RAMP = { durationS: 5, endBar: 6 } as const;

// The shot as the model sends it back: the baseline's values with its changes applied.
// Code takes each change from the baseline and clamps it.
export interface ShotTargets {
  brewTempF: number;
  ratio: number;
  // Null when the baseline has no pre-infusion; one is never added.
  preInfusionS: number | null;
  preInfusionBar: number | null;
  fillFlowMlS: number | null;
  // One entry per infusion step, in order.
  infusion: { durationS: number; pressureBar: number }[];
  rampDown: boolean;
  // Null when there is no ramp down.
  rampEndBar: number | null;
  transition: Transition;
  decliningTemp: boolean;
}

// The baseline in the shape of the model's answer, so leaving a value alone means copying it.
export function targetsOf(base: BaselineShot): ShotTargets {
  const pre = base.stages[0]?.kind === 'preinfusion' ? base.stages[0] : null;
  const ramp = base.stages.find((st) => st.kind === 'rampdown');
  return {
    brewTempF: base.brewTempF,
    ratio: base.ratio,
    preInfusionS: pre?.durationS ?? null,
    preInfusionBar: pre?.pressureBar ?? null,
    fillFlowMlS: pre?.flowLimitMlS ?? null,
    infusion: base.stages
      .filter((st) => st.kind === 'infusion')
      .map((st) => ({ durationS: st.durationS, pressureBar: st.pressureBar })),
    rampDown: ramp !== undefined,
    rampEndBar: ramp?.endPressureBar ?? null,
    transition: base.transition,
    decliningTemp: base.decliningTemp,
  };
}

// Twice a limit is a misread answer, such as a change sent where a value belongs, not a bold edit.
// Returns what is wrong, or nothing when the answer is usable.
export function implausibleTargets(base: BaselineShot, t: ShotTargets): string[] {
  const L = EDIT_LIMITS;
  const want = targetsOf(base);
  const problems: string[] = [];
  const check = (name: string, value: number | null, from: number | null, limit: number) => {
    if (value == null || from == null) return;
    if (Math.abs(value - from) > 2 * limit)
      problems.push(`${name} ${value} is far from the baseline's ${from}`);
  };
  check('brewTempF', t.brewTempF, want.brewTempF, L.tempF);
  check('ratio', t.ratio, want.ratio, L.ratio);
  check('preInfusionS', t.preInfusionS, want.preInfusionS, L.preInfusionS);
  check('preInfusionBar', t.preInfusionBar, want.preInfusionBar, L.preInfusionBar);
  if (t.infusion.length !== want.infusion.length) {
    problems.push(
      `infusion has ${t.infusion.length} steps, not the baseline's ${want.infusion.length}`,
    );
  }
  t.infusion.forEach((st, i) => {
    check(`infusion[${i}].durationS`, st.durationS, want.infusion[i]?.durationS ?? null, L.stageS);
    check(
      `infusion[${i}].pressureBar`,
      st.pressureBar,
      want.infusion[i]?.pressureBar ?? null,
      L.stageBar,
    );
  });
  return problems;
}

const within = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

// Symmetric, so a change never vanishes in one direction only.
function stepped(v: number, limit: number, step: number): number {
  const clamped = within(v || 0, -limit, limit);
  return Math.sign(clamped) * Math.round(Math.abs(clamped) / step) * step;
}

// Null keeps the baseline's value.
const changeFrom = (from: number, target: number | null) => (target == null ? 0 : target - from);

const sumS = (stages: BaselineStage[], end = stages.length) =>
  stages.slice(0, end).reduce((sum, st) => sum + st.durationS, 0);

// Lengthening that pushed a step-down or ramp down past the yield point is undone, latest first.
function keepLatePhasesEarly(stages: BaselineStage[], base: BaselineStage[]) {
  const firstInfusion = stages.findIndex((st) => st.kind === 'infusion');
  for (let i = firstInfusion + 1; i < stages.length; i++) {
    const limit = Math.max(EDIT_LIMITS.lateStartS, sumS(base, i));
    let over = sumS(stages, i) - limit;
    for (let j = i - 1; j >= 0 && over > 0; j--) {
      const give = Math.min(over, stages[j].durationS - base[j].durationS);
      if (give > 0) {
        stages[j].durationS -= give;
        over -= give;
      }
    }
  }
}

// Trimming only undoes lengthening; a short shot grows at the end, which moves no phase later.
function keepTotalNearBaseline(stages: BaselineStage[], base: BaselineStage[]) {
  const baseTotal = sumS(base);
  let over = sumS(stages) - (baseTotal + EDIT_LIMITS.totalS);
  for (let j = stages.length - 1; j >= 0 && over > 0; j--) {
    const floor = base[j]?.kind === stages[j].kind ? base[j].durationS : stages[j].durationS;
    const give = Math.min(over, stages[j].durationS - floor);
    if (give > 0) {
      stages[j].durationS -= give;
      over -= give;
    }
  }
  const short = baseTotal - EDIT_LIMITS.totalS - sumS(stages);
  if (short > 0) stages[stages.length - 1].durationS += short;
}

// Pure and deterministic: the same baseline and targets always give the same shot.
export function applyTargets(base: BaselineShot, t: ShotTargets): BaselineShot {
  const L = EDIT_LIMITS;
  const brewTempF = Math.min(
    MAX_TEMP_F,
    base.brewTempF + stepped(t.brewTempF - base.brewTempF, L.tempF, 1),
  );
  const ratio = snapRatio(
    base.ratio + stepped(t.ratio - base.ratio, L.ratio, ES1_LIMITS.ratio.step),
  );

  const stages = base.stages.filter((st) => st.kind !== 'rampdown').map((st) => ({ ...st }));
  const pre = stages[0]?.kind === 'preinfusion' ? stages[0] : null;
  if (pre) {
    const { durationS, holdPressureBar, fillFlowMlS } = ES1_LIMITS.preInfusion;
    pre.durationS = within(
      pre.durationS + stepped(changeFrom(pre.durationS, t.preInfusionS), L.preInfusionS, 1),
      durationS.min,
      durationS.max,
    );
    pre.pressureBar = pre.endPressureBar = within(
      pre.pressureBar + stepped(changeFrom(pre.pressureBar, t.preInfusionBar), L.preInfusionBar, 1),
      holdPressureBar.min,
      holdPressureBar.max,
    );
    if (t.fillFlowMlS != null) {
      pre.flowLimitMlS = within(
        Math.round(t.fillFlowMlS * 10) / 10,
        Math.max(L.fillFlowMlS.min, fillFlowMlS.min),
        Math.min(L.fillFlowMlS.max, fillFlowMlS.max),
      );
    }
  }

  const infusion = stages.filter((st) => st.kind === 'infusion');
  let previousBar: number = ES1_LIMITS.pressureBar.max;
  infusion.forEach((st, i) => {
    const target = t.infusion[i];
    if (target) {
      st.durationS = within(
        st.durationS + stepped(target.durationS - st.durationS, L.stageS, 1),
        ES1_LIMITS.stageDurationS.min,
        ES1_LIMITS.stageDurationS.max,
      );
      st.pressureBar = st.endPressureBar = within(
        st.pressureBar + stepped(target.pressureBar - st.pressureBar, L.stageBar, 0.5),
        ES1_LIMITS.pressureBar.min,
        ES1_LIMITS.pressureBar.max,
      );
    }
    // A step-down stays a step down.
    if (st.pressureBar > previousBar) st.pressureBar = st.endPressureBar = previousBar;
    previousBar = st.pressureBar;
  });

  const lastBar = infusion.at(-1)?.endPressureBar;
  if (t.rampDown && lastBar !== undefined) {
    const baseRamp = base.stages.find((st) => st.kind === 'rampdown');
    const wanted = t.rampEndBar ?? baseRamp?.endPressureBar ?? DEFAULT_RAMP.endBar;
    const endBar = Math.min(
      within(Math.round(wanted * 2) / 2, L.rampEndBar.min, L.rampEndBar.max),
      lastBar - 0.5,
    );
    stages.push({
      kind: 'rampdown',
      label: 'Ramp down',
      durationS: baseRamp?.durationS ?? DEFAULT_RAMP.durationS,
      pressureBar: lastBar,
      endPressureBar: Math.max(ES1_LIMITS.pressureBar.min, endBar),
      flowLimitMlS: FILL_FLOW,
    });
  }

  keepLatePhasesEarly(stages, base.stages);
  keepTotalNearBaseline(stages, base.stages);

  return {
    ...base,
    brewTempF,
    ratio,
    stages,
    transition: t.transition,
    decliningTemp: t.decliningTemp,
  };
}

// What the edits changed, in plain words. Written by code so it always matches the curve.
export function describeEdits(
  base: BaselineShot,
  shot: BaselineShot,
  unit: TempUnit = DEFAULT_TEMP_UNIT,
): string[] {
  const changes: string[] = [];
  if (shot.brewTempF !== base.brewTempF)
    changes.push(
      `Temperature ${shownTemp(fToC(base.brewTempF), unit)} → ${formatTemp(fToC(shot.brewTempF), unit)}`,
    );
  if (shot.ratio !== base.ratio)
    changes.push(`Ratio ${formatRatio(base.ratio)} → ${formatRatio(shot.ratio)}`);

  const baseRamp = base.stages.find((st) => st.kind === 'rampdown');
  const ramp = shot.stages.find((st) => st.kind === 'rampdown');
  shot.stages.forEach((st, i) => {
    const was = base.stages[i];
    if (st.kind === 'rampdown' || was?.kind !== st.kind) return;
    const label = st.label ?? st.kind;
    if (st.durationS !== was.durationS)
      changes.push(`${label} ${was.durationS} → ${st.durationS} s`);
    if (st.pressureBar !== was.pressureBar)
      changes.push(`${label} ${was.pressureBar} → ${st.pressureBar} bar`);
    if (st.kind === 'preinfusion' && st.flowLimitMlS !== was.flowLimitMlS)
      changes.push(`${label} fill ${was.flowLimitMlS} → ${st.flowLimitMlS} ml/s`);
  });

  if (ramp && !baseRamp) {
    changes.push(
      `Ramp down added: ${ramp.pressureBar} to ${ramp.endPressureBar} bar over ${ramp.durationS} s`,
    );
  } else if (!ramp && baseRamp) {
    changes.push('Ramp down removed');
  } else if (ramp && baseRamp) {
    if (ramp.endPressureBar !== baseRamp.endPressureBar)
      changes.push(`Ramp down ends at ${baseRamp.endPressureBar} → ${ramp.endPressureBar} bar`);
    if (ramp.durationS !== baseRamp.durationS)
      changes.push(`Ramp down ${baseRamp.durationS} → ${ramp.durationS} s`);
  }

  if (shot.transition !== base.transition) changes.push(`Transitions ${shot.transition}`);
  if (shot.decliningTemp !== base.decliningTemp)
    changes.push(`Declining temperature ${shot.decliningTemp ? 'on' : 'off'}`);
  return changes;
}
