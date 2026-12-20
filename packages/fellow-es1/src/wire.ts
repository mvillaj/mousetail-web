// ES1 wire format: flat pre-infusion fields, `infusion[]` steps, one ramp. Only folder "custom" is ours; never send `version`.
export interface Es1WireProfile {
  title: string;
  notes: string;
  roasterName?: string | null;
  grindSize: number;
  dose: number;
  ratio: number;
  // Celsius. Not always a clean 0.5 step -- the machine displays Fahrenheit.
  temperature: number;
  adaptive: boolean;
  // "off" | "on" observed.
  decliningTemp: string;
  // "smooth" | "fast" observed.
  transition: string;
  preInfusionEnabled: boolean;
  // 1-9 bar.
  preInfusionHoldPressure: number;
  // 1-6.5 ml/s, 0.1 steps.
  preInfusionFillFlowRate: number;
  // 1-120 s.
  preInfusionDuration: number;
  infusion: { duration: number; pressure: number }[];
  rampDownEnabled: boolean;
  rampDownEndPressure: number | null;
  rampDownDuration: number | null;
  folder: string;
  // Unix seconds at write time. The device record carries the last one applied.
  settingsVersion: number;
}

// Server-managed fields that come back on a read but must not be sent.
export interface Es1WireProfileRead extends Es1WireProfile {
  id: string;
  // True on exactly the factory profiles; stronger than `folder`, which Fellow spells inconsistently.
  isDefaultProfile?: boolean;
  synced?: boolean;
  version?: number;
  deviceId?: string;
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string | null;
  imageUrl?: string;
}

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
