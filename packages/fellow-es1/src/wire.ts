import { z } from 'zod';

// ES1 wire format: flat pre-infusion fields, `infusion[]` steps, one ramp. Only folder "custom" is ours; never send `version`.
const profileFields = {
  title: z.string(),
  notes: z.string(),
  roasterName: z.string().nullable().optional(),
  grindSize: z.number(),
  dose: z.number(),
  ratio: z.number(),
  // Celsius. Not always a clean 0.5 step -- the machine displays Fahrenheit.
  temperature: z.number(),
  adaptive: z.boolean(),
  // "off" | "on" observed.
  decliningTemp: z.string(),
  // "smooth" | "fast" observed.
  transition: z.string(),
  preInfusionEnabled: z.boolean(),
  preInfusionHoldPressure: z.number(),
  preInfusionFillFlowRate: z.number(),
  preInfusionDuration: z.number(),
  infusion: z.array(z.object({ duration: z.number(), pressure: z.number() })),
  rampDownEnabled: z.boolean(),
  rampDownEndPressure: z.number().nullable(),
  rampDownDuration: z.number().nullable(),
  folder: z.string(),
  // Unix seconds at write time. The device record carries the last one applied.
  settingsVersion: z.number(),
};

// A payload Fellow will take. Parsing drops read-only fields such as `id` and `version`.
export const es1WireProfileSchema = z.object({
  ...profileFields,
  // Whole bar: Fellow refuses a fraction.
  preInfusionHoldPressure: z.number().int().min(1).max(9),
  preInfusionFillFlowRate: z.number().min(1).max(6.5),
  preInfusionDuration: z.number().min(1).max(120),
});

// A profile as Fellow returns it. Shape only, and fields this package doesn't know are kept.
export const es1WireProfileReadSchema = z.looseObject({
  ...profileFields,
  id: z.string(),
  // True on exactly the factory profiles; stronger than `folder`, which Fellow spells inconsistently.
  isDefaultProfile: z.boolean().optional(),
  synced: z.boolean().optional(),
  version: z.number().optional(),
  deviceId: z.string().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  deletedAt: z.string().nullable().optional(),
  imageUrl: z.string().optional(),
});

export type Es1WireProfile = z.infer<typeof es1WireProfileSchema>;
export type Es1WireProfileRead = z.infer<typeof es1WireProfileReadSchema>;

// The only folder a client is entitled to write into.
export const CUSTOM_FOLDER = 'custom';

// Fails closed: an unknown folder reads as factory. Case-insensitive because Fellow's spelling varies.
export function profileOrigin(wire: Es1WireProfileRead): 'factory' | 'drop' | 'custom' {
  if (wire.isDefaultProfile === true) return 'factory';
  const folder = String(wire.folder ?? '')
    .trim()
    .toLowerCase();
  if (folder === 'fellow') return 'factory';
  if (folder === 'drops') return 'drop';
  if (folder === CUSTOM_FOLDER) return 'custom';
  return 'factory';
}

// Only custom profiles may be written in place.
export function isEditable(wire: Es1WireProfileRead): boolean {
  return profileOrigin(wire) === 'custom';
}

// The ES1 draws any character it lacks as a box, so names and notes go as plain ASCII.
// Accents come off their letters; anything with no ASCII stand-in is dropped.
const ASCII_STAND_INS: [RegExp, string][] = [
  [/[\u00b7\u2022\u2013\u2014\u2212]/g, '-'],
  [/\u2026/g, '...'],
  [/\u2044/g, '/'],
  [/[\u2018\u2019]/g, "'"],
  [/[\u201c\u201d]/g, '"'],
  [/\u00df/g, 'ss'],
  [/\u00e6/g, 'ae'],
  [/\u00c6/g, 'AE'],
  [/\u0153/g, 'oe'],
  [/\u0152/g, 'OE'],
  [/\u00f8/g, 'o'],
  [/\u00d8/g, 'O'],
];

const NOT_MACHINE_TEXT = /[^\x20-\x7e\n\t]/;

// True when the ES1 can show the text as written.
export function isMachineText(text: string): boolean {
  return !NOT_MACHINE_TEXT.test(text);
}

// Plain ASCII passes untouched, so a profile that sent fine before sends the same.
export function toMachineText(text: string): string {
  if (isMachineText(text)) return text;
  let out = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  for (const [from, to] of ASCII_STAND_INS) out = out.replace(from, to);
  return out
    .replace(/\t/g, ' ')
    .replace(/[^\x20-\x7e\n]/g, '')
    .replace(/ {2,}/g, ' ')
    .trim();
}
