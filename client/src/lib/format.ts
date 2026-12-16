export const fmt = (n: number | null | undefined, digits = 1) =>
  n == null ? '—' : Number(n).toFixed(digits).replace(/\.0$/, '');

export const ratio = (dose: number, out: number) => formatRatio(out / dose);

// Storage stays Celsius; see packages/shared/src/temp.ts. Re-exported so the server can convert too.
import {
  formatRatio,
  roundF,
  type LatteArtPattern,
  type MilkDrink,
  type Shot,
} from '@brewlab/shared';

export { cToF, fToC, roundF } from '@brewlab/shared';

export const tempF = (c: number | null | undefined) => (c == null ? '—' : `${roundF(c)} °F`);

export function relativeDate(iso: string): string {
  const then = new Date(iso);
  const days = Math.floor((Date.now() - then.getTime()) / 86400_000);
  if (days === 0)
    return `Today, ${then.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

// `new Date('2026-11-20')` is midnight UTC, the evening before west of Greenwich.
function localDate(iso: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00`) : new Date(iso);
}

// Steps local calendar days, not 24-hour blocks, so a clock change can't shift the date.
export function addDays(iso: string, days: number): string {
  const d = localDate(iso);
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Local calendar days, so roasted yesterday is 1 whatever the hour.
// The API takes any string here, so an unreadable date counts as none.
export function daysOffRoast(roastDate: string | null, at: number = Date.now()): number | null {
  if (!roastDate) return null;
  const roasted = localDate(roastDate);
  if (Number.isNaN(roasted.getTime())) return null;
  roasted.setHours(0, 0, 0, 0);
  const day = new Date(at);
  day.setHours(0, 0, 0, 0);
  // Rounded, not floored: a day across a clock change is 23 or 25 hours.
  return Math.round((day.getTime() - roasted.getTime()) / 86400_000);
}

export function shortDate(iso: string): string {
  const d = localDate(iso);
  return d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
}

export const TASTE_LABELS: Record<number, string> = {
  [-2]: 'Sour / sharp',
  [-1]: 'Leaning sour',
  0: 'Balanced',
  1: 'Leaning bitter',
  2: 'Bitter / drying',
};

export const ROAST_LEVELS = ['light', 'medium-light', 'medium', 'medium-dark', 'dark'] as const;
export const PROCESSES = [
  'washed',
  'natural',
  'honey',
  'anaerobic',
  'experimental',
  'other',
] as const;

export const MILK_DRINK_LABELS: Record<MilkDrink, string> = {
  cortado: 'Cortado',
  'flat-white': 'Flat white',
  latte: 'Latte',
  cappuccino: 'Cappuccino',
  other: 'Milk drink',
};

export const LATTE_ART_LABELS: Record<LatteArtPattern, string> = {
  heart: 'Heart',
  tulip: 'Tulip',
  rosetta: 'Rosetta',
  swan: 'Swan',
  other: 'Own pattern',
};

// "Flat white · tulip", or null when nothing was poured.
export function pourCaption(s: Pick<Shot, 'milkDrink' | 'latteArt'>): string | null {
  if (!s.milkDrink) return null;
  const drink = MILK_DRINK_LABELS[s.milkDrink];
  return s.latteArt ? `${drink} · ${LATTE_ART_LABELS[s.latteArt].toLowerCase()}` : drink;
}
