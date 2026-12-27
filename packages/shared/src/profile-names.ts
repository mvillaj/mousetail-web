// Profile names stop at 50 characters, coffee names at 120.
export const PROFILE_NAME_MAX = 50;

// Fits a name to the profile limit: the base is cut, never the suffix.
// Plain ASCII dots, not …: the ES1 draws characters it lacks as a box.
export function fitProfileName(base: string, suffix: string): string {
  const room = PROFILE_NAME_MAX - suffix.length;
  const name = base.trim().replace(/\s+/g, ' ');
  const fitted = name.length <= room ? name : `${name.slice(0, room - 3).trimEnd()}...`;
  return fitted + suffix;
}

const nameKey = (name: string) => name.trim().toLowerCase();

// Case doesn't count: Fellow's API takes "Medium Roast" beside its own "Medium roast", and nobody can tell them apart.
export const sameProfileName = (a: string, b: string) => nameKey(a) === nameKey(b);

// The base name, or Fellow's way out of a clash: "X copy", then "X copy 2", "X copy 3"…
export function uniqueProfileName(base: string, taken: Iterable<string>): string {
  const names = new Set([...taken].map(nameKey));
  // A free name is kept as given, so an import matches what the machine shows.
  const plain = base.trim();
  if (!names.has(nameKey(plain))) return plain;
  for (let n = 1; ; n++) {
    const candidate = fitProfileName(base, n === 1 ? ' copy' : ` copy ${n}`);
    if (!names.has(nameKey(candidate))) return candidate;
  }
}

// Named for the bag and the curve's shape. A plain dash, not ·, for the same reason.
export function profileNameFor(coffeeName: string, shape: string): string {
  return fitProfileName(coffeeName, ` - ${shape}`);
}
