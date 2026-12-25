import type { DatabaseSync } from 'node:sqlite';
import {
  es1WireProfileReadSchema,
  profileOrigin,
  type Es1WireProfile,
  type Es1WireProfileRead,
} from 'fellow-es1';
import {
  DEFAULT_TEMP_UNIT,
  cToF,
  formatRatio,
  formatTemp,
  sameTemp,
  uniqueProfileName,
  type Es1Profile,
  type TempUnit,
} from '@brewlab/shared';
import { fromEs1Wire, preservedFrom, toEs1Payload } from '../fellow/live.ts';
import { jsonCol, nowIso } from './db.ts';
import { profileNamesOf } from './profile-names.ts';

const num = (n: number | null | undefined) => (n == null ? '—' : String(Math.round(n * 100) / 100));
// Trimmed: trailing space in notes means nothing to the user, and the push answer and the listing may not agree on it.
const text = (v: string | null | undefined) => v?.trim() || '—';
const onOff = (v: boolean | string | null | undefined) =>
  v === true || v === 'on' ? 'On' : v === false || v === 'off' ? 'Off' : '—';

// What the user can see or change on the machine, as shown. Left out: id, timestamps and settingsVersion, which Fellow rewrites on its own.
const FIELDS: {
  label: string;
  show: (w: Es1WireProfile, unit: TempUnit) => string;
  // For a value whose rounded text can hide a change; otherwise the text decides.
  same?: (a: Es1WireProfile, b: Es1WireProfile) => boolean;
  // Used when a change is too small for `show` to tell the two apart.
  showFine?: (w: Es1WireProfile, unit: TempUnit) => string;
}[] = [
  { label: 'Name', show: (w) => text(w.title) },
  { label: 'Description', show: (w) => text(w.notes) },
  { label: 'Roaster', show: (w) => text(w.roasterName) },
  { label: 'Dose', show: (w) => `${num(w.dose)} g` },
  { label: 'Ratio', show: (w) => formatRatio(w.ratio) },
  // Compared as stored: 92.5 and 93 °C both round to 199 °F, but are different settings.
  {
    label: 'Temperature',
    show: (w, unit) => formatTemp(w.temperature, unit),
    same: (a, b) => sameTemp(a.temperature, b.temperature),
    showFine: (w, unit) =>
      `${(unit === 'C' ? w.temperature : cToF(w.temperature)).toFixed(1)} °${unit}`,
  },
  { label: 'Grind', show: (w) => num(w.grindSize) },
  { label: 'Transition', show: (w) => text(w.transition) },
  { label: 'Declining temperature', show: (w) => onOff(w.decliningTemp) },
  { label: 'Pre-infusion', show: (w) => onOff(w.preInfusionEnabled) },
  { label: 'Pre-infusion pressure', show: (w) => `${num(w.preInfusionHoldPressure)} bar` },
  { label: 'Pre-infusion flow', show: (w) => `${num(w.preInfusionFillFlowRate)} ml/s` },
  { label: 'Pre-infusion time', show: (w) => `${num(w.preInfusionDuration)} s` },
  {
    label: 'Infusion',
    show: (w) =>
      w.infusion.map((i) => `${num(i.duration)} s at ${num(i.pressure)} bar`).join('\n') || '—',
  },
  { label: 'Ramp down', show: (w) => onOff(w.rampDownEnabled) },
  { label: 'Ramp down pressure', show: (w) => `${num(w.rampDownEndPressure)} bar` },
  { label: 'Ramp down time', show: (w) => `${num(w.rampDownDuration)} s` },
  { label: 'Folder', show: (w) => text(w.folder) },
];

export interface WireChange {
  label: string;
  was: string;
  now: string;
}

// What differs between two copies of the same profile, as the user would read it.
export function wireChanges(
  before: Es1WireProfile,
  after: Es1WireProfile,
  unit: TempUnit = DEFAULT_TEMP_UNIT,
): WireChange[] {
  return FIELDS.flatMap(({ label, show, same, showFine }) => {
    const was = show(before, unit);
    const now = show(after, unit);
    if (same ? same(before, after) : was === now) return [];
    if (was === now && showFine) {
      return [{ label, was: showFine(before, unit), now: showFine(after, unit) }];
    }
    return [{ label, was, now }];
  });
}

// The live copy of a profile on a machine listing, or null once it is gone or can't be read.
export function onMachineById(
  onMachine: unknown[],
  fellowProfileId: string | null,
): Es1WireProfileRead | null {
  if (!fellowProfileId) return null;
  for (const entry of onMachine) {
    const parsed = es1WireProfileReadSchema.safeParse(entry);
    if (parsed.success && parsed.data.id === fellowProfileId && !parsed.data.deletedAt) {
      return parsed.data;
    }
  }
  return null;
}

// By id alone: a copy that can't be read is still there.
const listedCopy = (onMachine: unknown[], fellowProfileId: string) =>
  (onMachine as (Es1WireProfileRead | null)[]).find(
    (w) => w && String(w.id) === fellowProfileId && !w.deletedAt,
  );

export const isListed = (onMachine: unknown[], fellowProfileId: string) =>
  Boolean(listedCopy(onMachine, fellowProfileId));

// Whose the machine's copy is, by the machine's own listing: only the user's own MAY be deleted.
export function ownerOnMachine(
  onMachine: unknown[],
  fellowProfileId: string,
): 'user' | 'fellow' | 'gone' | 'unknown' {
  const copy = listedCopy(onMachine, fellowProfileId);
  if (!copy) {
    // Missing from a listing that can't be read is no sign that it was deleted.
    const readable = (onMachine as ({ id?: unknown } | null)[]).every((w) => w?.id != null);
    return readable ? 'gone' : 'unknown';
  }
  return profileOrigin(copy) === 'custom' ? 'user' : 'fellow';
}

// The machine a push goes to unless told otherwise: the one our copy is on, while the account still
// has it, else the first that takes espresso profiles. Never devices[0]: on a mixed account that is the Aiden.
export function defaultPushDevice<T extends { id: string; supportsEspressoProfiles: boolean }>(
  row: { origin: string | null; source_device_id: string | null },
  devices: T[],
): T | undefined {
  const espresso = devices.filter((d) => d.supportsEspressoProfiles);
  const own = row.origin === 'custom' ? row.source_device_id : null;
  return espresso.find((d) => d.id === own) ?? espresso[0];
}

// The machine's copy a push replaces, or null when it makes a new one: for a factory or Drop
// import, and for a copy deleted in the Fellow app.
export function copyToReplace(
  row: { origin: string | null; fellow_profile_id: string | null },
  onMachine: unknown[],
): string | null {
  const id = row.fellow_profile_id;
  if (row.origin !== 'custom' || !id) return null;
  return isListed(onMachine, id) ? id : null;
}

export type MachineCheck =
  // Not on the machine any more, or Fellow marks it deleted.
  | { status: 'gone' }
  // On the machine, but it can't be read, or there is no saved copy from the last sync to compare it with.
  | { status: 'unknown' }
  | { status: 'in_sync' }
  | { status: 'changed'; changes: WireChange[] };

// Where the machine's copy stands against what was saved at the last import or push.
export function checkAgainstMachine(
  syncedWire: unknown,
  fellowProfileId: string | null,
  onMachine: unknown[],
  unit: TempUnit = DEFAULT_TEMP_UNIT,
): MachineCheck {
  const current = onMachineById(onMachine, fellowProfileId);
  if (!current) {
    const listed = fellowProfileId !== null && isListed(onMachine, fellowProfileId);
    return { status: listed ? 'unknown' : 'gone' };
  }
  const baseline = es1WireProfileReadSchema.safeParse(jsonCol<unknown>(syncedWire, null));
  if (!baseline.success) return { status: 'unknown' };
  const changes = wireChanges(baseline.data, current, unit);
  return changes.length ? { status: 'changed', changes } : { status: 'in_sync' };
}

// What changed on the machine since the last sync, or null when nothing did or there is nothing to compare.
export function machineDrift(
  syncedWire: unknown,
  fellowProfileId: string | null,
  onMachine: unknown[],
  unit: TempUnit = DEFAULT_TEMP_UNIT,
): WireChange[] | null {
  const check = checkAgainstMachine(syncedWire, fellowProfileId, onMachine, unit);
  return check.status === 'changed' ? check.changes : null;
}

// Whether sending the profile as it is now would leave the machine's copy as it already is, so an
// edit that was undone does not leave it marked as unsent. No saved copy to compare means no.
export function matchesSyncedCopy(
  profile: Es1Profile,
  sourceWire: unknown,
  syncedWire: unknown,
): boolean {
  const baseline = es1WireProfileReadSchema.safeParse(jsonCol<unknown>(syncedWire, null));
  if (!baseline.success) return false;
  const preserved = preservedFrom(jsonCol<Es1WireProfileRead | null>(sourceWire, null));
  return wireChanges(baseline.data, toEs1Payload(profile, preserved)).length === 0;
}

// Fellow's copy replaces ours, keeping the profile's id so shots and history still point at it.
export function adoptMachineCopy(
  db: DatabaseSync,
  row: { id: string; user_id: string },
  wire: Es1WireProfileRead,
): void {
  const fromMachine = fromEs1Wire(wire);
  // The shelf allows a name once; Fellow allows it twice.
  const name = uniqueProfileName(fromMachine.name, profileNamesOf(db, row.user_id, row.id));
  const profile = { ...fromMachine, name, id: row.id };
  // A renamed copy no longer matches the machine, so it is not 'pushed'.
  const syncState = name === fromMachine.name ? 'pushed' : 'stale';
  const now = nowIso();
  db.prepare(
    `UPDATE brew_profiles
       SET name = ?, description = ?, profile = ?, sync_state = ?, source_wire = ?, synced_wire = ?,
           machine_state = 'in_sync', machine_checked_at = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    name,
    profile.description ?? null,
    JSON.stringify(profile),
    syncState,
    JSON.stringify(wire),
    JSON.stringify(wire),
    now,
    now,
    row.id,
  );
}
