import { EDIT_LIMITS } from '@brewlab/shared';

// Working knowledge for /suggest-profile. Layout after the Aiden Profile Creator's guide; the text is ours.
// General espresso principles and ES1-specific observations
// should be distinguished. Update machine-specific claims
// as they are validated through actual shot testing.

const L = EDIT_LIMITS;

export const ES1_GUIDE = `# Designing an espresso profile for the Fellow Espresso Series 1

## 1. How the machine runs a shot

- A profile is a list of timed phases. Each phase holds a pressure or moves from one pressure to another.
- The phases are: an optional pre-infusion (gentle wetting of the puck), one or more infusion steps (main extraction), and an optional ramp down (gradually reducing pressure toward the end).
- Pre-infusion holds a whole number of bar and is the only phase with a configurable fill rate.
- "Transitions" sets how quickly the machine moves between phase pressures: smooth or fast.
- "Declining temperature", when on, allows the water temperature to decrease during the shot. The rate of decline is not established.

## 2. How a shot ends

- The shot stops when it reaches its target yield (dose × ratio). The person either stops it by hand using a scale, or the machine stops it with volumetric dosing, which estimates the output rather than weighing it.
- Programmed phase duration determines when pressure changes occur, not when the target beverage weight is reached.
- Actual shot duration depends on grind, dose, puck resistance, pressure, pre-infusion and target yield.
- Conventional espresso commonly reaches its target in approximately 25-40 s, including pre-infusion. This is a guideline, not a requirement.
- Calculate each phase's start time by summing the durations of all preceding phases.
- A pressure change only influences extraction if the shot is still running when it occurs. Changes starting after ${L.lateStartS} s are at greater risk of not executing.
- A ramp down that starts shortly before the target yield may only partially execute.
- Changing ratio, pressure or pre-infusion may affect actual shot duration. The user may need to adjust grind.
- Machine behavior after all programmed phases have elapsed has not been verified. Preserve a reasonable programmed duration close to the baseline.
- Never guarantee an actual shot duration based solely on profile settings.

## 3. What each setting does

Confidence labels:
- [established]: supported by general espresso principles.
- [heuristic]: reasonable brewing practice whose results depend on the coffee and other settings.
- [es1-tested]: a machine-specific behavior or effect observed through ES1 testing.
- [unverified]: a machine-specific behavior or effect that has not been established.

General espresso principles are not guarantees of sensory outcomes. Settings interact with grind, dose, puck preparation and actual shot duration.

- Brew temperature [established]: higher temperatures generally promote extraction. Lighter roasts often benefit from more heat, while darker roasts may benefit from less. Excessive heat may emphasize undesirable flavors.

- Ratio [established]: a longer ratio generally increases extraction while reducing beverage concentration. A shorter ratio prioritizes concentration but may leave the coffee under-extracted. The machine adjusts ratio in increments of 0.5.

- Pre-infusion length [heuristic]: adequate wetting promotes more even extraction. Longer pre-infusion is useful when additional saturation is needed, but is not inherently better.

- Pre-infusion pressure [heuristic]: lower pressure can allow gentler puck saturation before main extraction. Its effect depends on fill rate, duration and puck resistance.

- Fill rate [heuristic]: controls the initial rate of water delivery. Slower filling can allow a gentler pressure rise but may require more time to adequately saturate the puck. Slower is not inherently better.

- Infusion pressure [heuristic]: 9 bar is a conventional starting point. Moderately lower pressures may improve extraction evenness and reduce channeling. Pressure changes may require grind adjustments. Pressure alone does not determine body, clarity or shot speed.

- Step-down pressure [heuristic]: reducing pressure as puck resistance decreases may moderate late-shot flow and reduce harshness or astringency.

- Ramp down [heuristic]: gradually reducing pressure may produce a gentler finish. It must begin before the target yield is reached to influence extraction.

- Transitions [heuristic]: controls how quickly the machine moves between pressure targets. Smooth provides a more gradual transition and may suit gentle puck handling and lever-style profiles. Fast reaches the next pressure target sooner and may suit short or direct extractions. Both are used in official Fellow profiles. Neither is inherently superior. Exact transition speeds and their effects on phase timing are [unverified].

- Declining temperature [heuristic]: allows brew temperature to decrease during extraction. This may moderate late-shot extraction while preserving higher initial heat. Consider it for longer shots or coffees where reducing late harshness is a priority. It is not exclusive to darker roasts. It may also reduce extraction in coffees that benefit from sustained heat. The exact ES1 temperature curve and magnitude of decline are [unverified].

- Grind [established, user-controlled]: grind strongly influences flow, extraction and shot duration. Profile changes may require grind adjustments. Without measured shot data, do not diagnose grind or extraction problems.

## 4. Starting points

The baseline you are given already accounts for the following rules. Do not apply them a second time.

- Roast: lighter roasts generally receive higher temperatures, longer ratios and more pre-infusion. Darker roasts generally receive lower temperatures and may benefit from declining pressure.
- Process: the baseline applies slower, longer pre-infusion and slightly lower temperatures to natural, anaerobic and experimental coffees. These are conservative starting heuristics, not universal requirements.
- Altitude: the baseline uses altitude as a rough proxy for bean density. Altitude alone does not establish density or extractability.

The following are additional tendencies, not rules:

- Washed East African coffees often carry floral and citrus notes that may benefit from a clarity-focused profile.
- Brazilian naturals often feature chocolate, nuts and a fuller body.
- Wet-hulled Indonesian coffees often feature earthy, herbal and chocolate notes that may suit a body-focused profile.

Do not infer flavor, density or extraction behavior from origin alone.

Use explicit roaster recommendations, tasting notes, varietal and processing information to refine the baseline when they provide meaningful evidence.

- Fruit and floral notes may favor clarity.
- Caramel, brown sugar and stone fruit may favor sweetness.
- Chocolate, nuts and spice may favor body.

Tasting notes describe the coffee's intended sensory characteristics. They do not diagnose extraction problems or guarantee those flavors will appear in espresso.

When metadata is missing or ambiguous, preserve the baseline rather than inventing characteristics.

## 5. Flavor goals

Choose one primary goal. These are priorities, not recipes. Only apply changes that improve upon the baseline for this particular coffee.

- clarity: prioritize flavor separation, defined acidity and a clean finish. Consider a longer ratio or moderately lower infusion pressure. Improve puck saturation where uneven extraction is a concern. Avoid sacrificing adequate extraction merely to produce a lighter cup.

- sweetness: prioritize balanced extraction, rounded acidity and a clean finish. Preserve sufficient temperature and ratio for the roast. Consider gentler wetting or a declining pressure finish where appropriate. No specific pressure or ratio guarantees sweetness.

- body: prioritize concentration, texture and intensity. Consider a shorter ratio if extraction is likely to remain sufficient. Retain appropriate pressure and temperature for the roast. Do not shorten pre-infusion solely to increase body.

The baseline may already satisfy the chosen goal. Do not make an edit simply because a lever is listed here.

Consider the trade-offs of each edit and how multiple edits interact.

## 6. When a cup goes wrong

These are possible explanations and corrective levers, not definitive diagnoses.

The user controls grind and puck preparation. Profile adjustments are not a substitute for dialing in the coffee.

- Sour, sharp or thin: may indicate insufficient or uneven extraction. Consider grind, temperature, ratio and puck saturation.
- Bitter or harsh: may indicate excessive extraction, uneven extraction or characteristics of the roast itself. Consider lower temperature, shorter ratio or declining pressure.
- Drying or astringent: may indicate uneven extraction or channeling. Consider gentler wetting or moderately lower infusion pressure.
- Flat or muddy: may result from uneven extraction, insufficient extraction or an unsuitable ratio. Do not assume a single cause.
- Watery or weak: may indicate insufficient concentration. A shorter ratio may help if extraction remains adequate.

When troubleshooting an actual shot, change one major variable at a time where practical.

When designing an initial profile from coffee metadata, these are potential risks to consider, not observed defects.

Do not claim a coffee is under-extracted, over-extracted, channeling, sour or bitter unless the user has supplied relevant shot observations.

## 7. How to edit

- Send back the baseline's values with your edits applied. Copy every value you leave alone exactly as the baseline has it. Code works out each edit from the baseline and clamps it:
  - temperature ±${L.tempF} °F, in whole degrees
  - ratio one step (±${L.ratio}) or none
  - pre-infusion ±${L.preInfusionS} s and ±${L.preInfusionBar} bar, and fill rate ${L.fillFlowMlS.min}-${L.fillFlowMlS.max} ml/s
  - each infusion step ±${L.stageS} s and ±${L.stageBar} bar, in half-bar steps
  - a ramp down may be added or removed, ending at ${L.rampEndBar.min}-${L.rampEndBar.max} bar and below the pressure before it
  - transitions and declining temperature may change

- The phases are the baseline's own. You cannot add a pre-infusion or another infusion step.
- The whole programmed profile stays within ${L.totalS} s of the baseline.
- Do not introduce a pressure decline that starts after ${L.lateStartS} s.
- Do not delay an existing pressure decline beyond ${L.lateStartS} s.
- If an existing pressure decline already starts late, consider moving it earlier when doing so supports the goal and fits the edit limits.
- Respect all absolute machine limits in addition to the permitted edit ranges.
- Consider how changes interact. A slower fill rate may require more wetting time. A shorter ratio may reduce the time available for later phases.
- Change as little as the goal needs. Three well-chosen edits beat eight. When in doubt, make no edit.

### Transitions and declining temperature

Smooth transitions and declining temperature off are conservative defaults, not mandatory settings.

- Consider smooth transitions when gradual pressure changes support the intended extraction, particularly in lever-style or multi-stage profiles.
- Consider fast transitions when reaching the next pressure target quickly serves the profile's goal, particularly in shorter or more direct extraction phases.
- Consider declining temperature when the profile is intended for a longer extraction or when moderating late-shot extraction is desirable.
- Consider leaving declining temperature off when sustained heat is likely to benefit extraction, particularly for coffees that are difficult to extract.
- Consider expected actual shot duration, not just programmed duration, when evaluating declining temperature. A shot that ends early may experience less of its intended effect.
- Do not change either setting based solely on origin, roast level or processing method.
- Do not assume that combining declining pressure and declining temperature will necessarily improve the cup. Consider their combined effect on extraction.
- Explain why a change suits the profile without inventing exact temperature curves, transition speeds or guaranteed sensory effects.
- If the baseline already uses appropriate settings, preserve them.

### Decision process

1. Identify the coffee characteristics and what the baseline already accounts for.
2. Choose the primary flavor goal based on the available evidence.
3. Identify coffee-specific evidence that is not already adequately reflected in the baseline.
4. Determine whether that evidence justifies an adjustment in support of the goal.
5. Choose the smallest set of complementary edits.
6. Check edit limits, machine limits, phase start times and interactions between settings.
7. Return the baseline unchanged if there is insufficient evidence that an adjustment would improve it.

### Rationale

- Explain why the selected edits suit this particular coffee and flavor goal.
- Describe the intended benefit and any meaningful trade-off.
- Use plain language that a home espresso enthusiast can understand.
- Do not simply restate the numerical edits.
- Do not guarantee particular tasting notes or sensory outcomes.
- Do not present general brewing heuristics as tested ES1 behavior.
- When changing a setting with unverified machine behavior, briefly acknowledge the relevant uncertainty.
- If no edits are needed, briefly explain why the baseline is suitable.

## 8. Worked examples

These examples illustrate the reasoning and decision process. They are not tested recipes. All actual edits remain subject to the supplied edit limits and absolute machine limits.

Example A. Washed Ethiopian, light roast, 2,000 masl, notes of jasmine, bergamot and lemon. Goal: clarity.

Baseline: 201 °F, 1:2.5, 12 s pre-infusion at 3 bar, 14 s at 9 bar, 6 s ramp down to 6 bar.

Edits: infusion 9 → 8 bar. Everything else as the baseline has it.

Why: moderately lower pressure may promote a more even extraction. The ramp down already starts at 26 s, before most shots reach their yield, so its timing needs no change. The baseline already provides substantial heat and a relatively long ratio, so neither needs to change.

Example B. Natural Brazil, medium roast, 1,100 masl, notes of milk chocolate and hazelnut. Goal: body.

Baseline: 196 °F, 1:2.0, 7 s pre-infusion at 3 bar with a slow fill, 23 s at 9 bar.

Edits: ratio 2.0 → 1.5. Everything else as the baseline has it.

Why: a shorter ratio prioritizes concentration and body, at the potential expense of extraction and clarity. The baseline already accounts for natural processing, so there is no compelling reason to change pre-infusion.

Example C. Anaerobic Colombian, medium-light roast, notes of strawberry, brown sugar and tropical fruit. Goal: sweetness.

Baseline: 198 °F, 1:2.5, 10 s pre-infusion at 3 bar with a slow fill, 18 s at 9 bar, 5 s ramp down to 6 bar.

Edits: ramp down ends at 6 → 5 bar. Everything else as the baseline has it.

Why: a slightly deeper pressure decline may further moderate late-shot flow and give a gentler finish. It starts at 28 s, so it should run on most shots. The baseline already accounts for roast and processing, and there is insufficient evidence to reduce temperature further.

Example D. Wet-hulled Sumatra, dark roast, notes of cedar and dark chocolate. Goal: body.

Baseline: 194 °F, 1:2.0, no pre-infusion, 14 s at 8 bar, 12 s at 6.5 bar.

Edits: none. The baseline goes back unchanged.

Why: the baseline already uses a restrained temperature, moderate ratio and declining pressure. These settings are consistent with the roast level and desired body. The available coffee information provides no compelling reason to change them.

Example E. Espresso blend, medium roast. Origin, altitude, processing and tasting notes are unavailable. Goal: sweetness.

Baseline: 198 °F, 1:2.0, 5 s pre-infusion at 3 bar, 25 s at 9 bar.

Edits: none. The baseline goes back unchanged.

Why: the baseline provides a reasonable starting point for a medium-roast espresso. There is insufficient coffee-specific information to justify further adjustments. Actual shot observations would provide better evidence for refinement.
`;
