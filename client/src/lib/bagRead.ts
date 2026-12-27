import type { CoffeeExtraction } from '@brewlab/shared';

// The form fields a read can fill, with the names the model reports them by.
const LABELS = {
  name: 'name',
  roaster: 'roaster',
  origin: 'origin',
  region: 'region',
  producer: 'producer',
  varietal: 'varietal',
  process: 'process',
  roastLevel: 'roast level',
  altitudeMasl: 'altitude',
  roastDate: 'roast date',
  tastingNotes: 'tasting notes',
} as const;

type BagField = keyof typeof LABELS;
type BagValues = Record<BagField, string>;
// The form holds a saved altitude as a number until it is edited.
export type BagForm = Record<BagField, string | number>;

const FIELDS = Object.keys(LABELS) as BagField[];
const isField = (name: string): name is BagField => name in LABELS;
const blank = (value: string | number) => String(value).trim() === '';

const valuesOf = (x: CoffeeExtraction): BagValues => ({
  name: x.name,
  roaster: x.roaster,
  origin: x.origin ?? '',
  region: x.region ?? '',
  producer: x.producer ?? '',
  varietal: x.varietal ?? '',
  process: x.process ?? '',
  roastLevel: x.roastLevel ?? '',
  altitudeMasl: x.altitudeMasl === null ? '' : String(x.altitudeMasl),
  roastDate: x.roastDate ?? '',
  tastingNotes: x.tastingNotes.join(', '),
});

// What a read changes on the form. A blank never erases; `onlyBlanks` also leaves filled fields alone.
export function fillFrom(
  form: BagForm,
  x: CoffeeExtraction,
  { onlyBlanks = false } = {},
): Partial<BagValues> {
  const values = valuesOf(x);
  return Object.fromEntries(
    FIELDS.filter((k) => !blank(values[k]) && !(onlyBlanks && !blank(form[k]))).map((k) => [
      k,
      values[k],
    ]),
  );
}

export interface BagRead {
  from: 'page' | 'text' | 'photo';
  // Fields the model filled from what it knows, with the value it gave.
  derived: { field: BagField; value: string }[];
  notFound: BagField[];
}

// `earlier` is what was already read. Its guesses still need checking, unless this read states the same thing.
export function bagRead(
  from: BagRead['from'],
  x: CoffeeExtraction,
  earlier: BagRead | null = null,
): BagRead {
  const values = valuesOf(x);
  return {
    from,
    derived: [
      ...(earlier?.derived ?? []).filter(
        ({ field, value }) => values[field] !== value || x.derived.includes(field),
      ),
      ...x.derived.filter(isField).map((field) => ({ field, value: values[field] })),
    ],
    notFound: x.notFound.filter(isField),
  };
}

// Judged against the form as it stands: a guess someone corrected, or a gap they filled, drops off.
export function toCheck(form: BagForm, read: BagRead): string[] {
  const fields = read.derived
    .filter(({ field, value }) => !blank(value) && String(form[field]) === value)
    .map(({ field }) => LABELS[field]);
  return [...new Set(fields)];
}

export const stillMissing = (form: BagForm, read: BagRead): string[] =>
  read.notFound.filter((field) => blank(form[field])).map((field) => LABELS[field]);
