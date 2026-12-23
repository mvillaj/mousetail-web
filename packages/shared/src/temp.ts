// The ES1 is Fahrenheit-native. Storage stays Celsius; anything shown to a person, the model included, converts at the edge.
export const cToF = (c: number) => (c * 9) / 5 + 32;
export const fToC = (f: number) => ((f - 32) * 5) / 9;

// Whole degrees F, the way the machine displays them.
export const roundF = (c: number) => Math.round(cToF(c));

export const TEMP_UNITS = ['F', 'C'] as const;
export type TempUnit = (typeof TEMP_UNITS)[number];
export const DEFAULT_TEMP_UNIT: TempUnit = 'F';

// The Fellow app's steps: whole degrees in °F, half degrees in °C.
export const TEMP_STEP: Record<TempUnit, number> = { F: 1, C: 0.5 };

// A stored temperature as the person reads it, on their unit's steps.
export const shownTemp = (c: number, unit: TempUnit) =>
  unit === 'C' ? Math.round(c * 2) / 2 : roundF(c);

// What the person typed, as it is stored: on their unit's steps, so what is saved is what is shown.
export const storedTemp = (n: number, unit: TempUnit) =>
  unit === 'C' ? Math.round(n * 2) / 2 : fToC(Math.round(n));

// A limit may fall between steps, so a temperature that reads as allowed can sit just past it. That one becomes the limit.
export function fitTempToLimits(
  c: number,
  unit: TempUnit,
  { min, max }: { min: number; max: number },
): number {
  const shown = shownTemp(c, unit);
  const readsAllowed = shown >= shownTemp(min, unit) && shown <= shownTemp(max, unit);
  return readsAllowed ? Math.min(max, Math.max(min, c)) : c;
}

export const formatTemp = (c: number, unit: TempUnit) => `${shownTemp(c, unit)} °${unit}`;

// Half of the smallest step in either unit: rounding never reads as an edit, and a real edit always does.
export const sameTemp = (a: number, b: number) => Math.abs(a - b) < 0.25;
