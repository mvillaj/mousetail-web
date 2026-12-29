import {
  isTransition,
  publicName,
  type BrewProfileRecord,
  type ChangelogEntry,
  type Coffee,
  type Es1Profile,
  type Grinder,
  type GrinderCalibration,
  type GrinderScale,
  type Machine,
  type MachineCapabilities,
  type MachineLimits,
  type Process,
  type RoastLevel,
  type Shot,
  type ShotCurve,
} from '@brewlab/shared';
import { decliningTempFromWire } from '../fellow/live.ts';
import { jsonCol } from './db.ts';
import { photoUrl } from './photos.ts';

// A row as SQLite hands it over. Each mapper asserts the shape of its own table and joins.
type Row = Record<string, unknown>;

// The columns below mirror server/migrations. Optional ones are joined or counted by some reads only.
type OwnerColumns = {
  owner_real_name?: string | null;
  owner_username?: string | null;
  owner_show_real_name?: number | null;
};

type GrinderRow = {
  id: string;
  user_id: string;
  built_in_id: string | null;
  name: string;
  burr_type: string | null;
  scale: string;
  calibration: string;
  is_default: number;
  notes: string | null;
  created_at: string;
};

type MachineRow = {
  id: string;
  user_id: string;
  built_in_id: string | null;
  name: string;
  capabilities: string;
  limits: string;
  is_default: number;
  notes: string | null;
  created_at: string;
};

type CoffeeRow = OwnerColumns & {
  id: string;
  owner_id: string;
  name: string;
  roaster: string;
  origin: string | null;
  region: string | null;
  producer: string | null;
  varietal: string | null;
  process: Process | null;
  roast_level: RoastLevel | null;
  altitude_masl: number | null;
  roast_date: string | null;
  tasting_notes: string;
  url: string | null;
  notes: string | null;
  is_public: number;
  cloned_from_id: string | null;
  created_at: string;
  pinned_at: string | null;
  finished_at: string | null;
  bag_opened_at: string | null;
  photo_id?: string | null;
  shot_count?: number;
  avg_rating?: number | null;
  well_rated_count?: number;
  clone_count?: number;
};

type ShotRow = {
  id: string;
  user_id: string;
  coffee_id: string | null;
  grinder_id: string | null;
  machine_id: string | null;
  profile_id: string | null;
  brewed_at: string;
  grind_setting: number | null;
  grind_microns: number | null;
  dose_g: number;
  yield_g: number;
  shot_time_s: number;
  pre_infusion_s: number | null;
  brew_temp_c: number | null;
  peak_pressure_bar: number | null;
  basket: string | null;
  wdt: number;
  rating: number | null;
  taste_balance: number | null;
  flavour_notes: string;
  notes: string | null;
  milk_drink: Shot['milkDrink'];
  latte_art: Shot['latteArt'];
  created_at: string;
  coffee_name?: string | null;
  coffee_roast_level?: RoastLevel | null;
  grinder_name?: string | null;
  machine_name?: string | null;
  profile_name?: string | null;
  profile_ratio?: unknown;
  profile_duration_s?: unknown;
  photo_id?: string | null;
};

type ShotCurveRow = {
  step_s: number;
  pour_s: number;
  weights_g: string;
  plan: string | null;
};

type ProfileRow = OwnerColumns & {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  is_public: number;
  profile: string;
  sync_state: BrewProfileRecord['syncState'];
  fellow_profile_id: string | null;
  last_pushed_at: string | null;
  origin: BrewProfileRecord['origin'];
  source_device_id: string | null;
  source_wire: string | null;
  share_link: string | null;
  machine_state: BrewProfileRecord['machineState'];
  machine_checked_at: string | null;
  created_at: string;
  updated_at: string;
};

type ChangelogRow = {
  id: string;
  title: string;
  version: string | null;
  published_on: string;
  changes: string;
  body: string;
  created_at: string;
  updated_at: string;
  author_name?: string | null;
};

// Join `users u` and select this; toCoffee and toProfile turn it into the owner's public name.
// display_name is left out: it may be the owner's email prefix.
export const OWNER_COLUMNS =
  'u.real_name AS owner_real_name, u.username AS owner_username, u.show_real_name AS owner_show_real_name';

// Rows read without the owner join have no owner_show_real_name, and get no name.
const ownerPublicName = (r: OwnerColumns): string | undefined =>
  r.owner_show_real_name == null
    ? undefined
    : publicName({
        realName: r.owner_real_name ?? null,
        username: r.owner_username ?? null,
        showRealName: Boolean(r.owner_show_real_name),
      });

// For rows just written on this connection: `undefined` is a real bug, so fail loudly and name it.
export function required<T>(row: T | undefined, what: string): T {
  if (!row) throw new Error(`Expected ${what} to exist immediately after writing it`);
  return row;
}

export const toGrinder = (row: Row): Grinder => {
  const r = row as GrinderRow;
  return {
    id: r.id,
    userId: r.user_id,
    builtInId: r.built_in_id ?? null,
    name: r.name,
    burrType: r.burr_type ?? null,
    scale: jsonCol<GrinderScale>(r.scale, {
      kind: 'clicks',
      min: 0,
      max: 40,
      step: 1,
      unitLabel: 'clicks',
    }),
    calibration: jsonCol<GrinderCalibration>(r.calibration, {
      umPerUnit: 25,
      interceptUm: 150,
      source: 'estimated',
    }),
    isDefault: Boolean(r.is_default),
    notes: r.notes ?? null,
    createdAt: r.created_at,
  };
};

export const toMachine = (row: Row): Machine => {
  const r = row as MachineRow;
  return {
    id: r.id,
    userId: r.user_id,
    builtInId: r.built_in_id ?? null,
    name: r.name,
    capabilities: jsonCol<MachineCapabilities>(r.capabilities, { profiling: 'none', cloud: null }),
    limits: jsonCol<MachineLimits>(r.limits, { tempC: { min: 80, max: 105 }, maxPressureBar: 15 }),
    isDefault: Boolean(r.is_default),
    notes: r.notes ?? null,
    createdAt: r.created_at,
  };
};

export const toCoffee = (row: Row): Coffee => {
  const r = row as CoffeeRow;
  return {
    id: r.id,
    ownerId: r.owner_id,
    ownerName: ownerPublicName(r) ?? '',
    name: r.name,
    roaster: r.roaster,
    origin: r.origin ?? null,
    region: r.region ?? null,
    producer: r.producer ?? null,
    varietal: r.varietal ?? null,
    process: r.process ?? null,
    roastLevel: r.roast_level ?? null,
    altitudeMasl: r.altitude_masl ?? null,
    roastDate: r.roast_date ?? null,
    tastingNotes: jsonCol(r.tasting_notes, [] as string[]),
    url: r.url ?? null,
    notes: r.notes ?? null,
    isPublic: Boolean(r.is_public),
    clonedFromId: r.cloned_from_id ?? null,
    createdAt: r.created_at,
    pinnedAt: r.pinned_at ?? null,
    finishedAt: r.finished_at ?? null,
    bagOpenedAt: r.bag_opened_at ?? null,
    // Reads that show the owner their bags fill these in.
    freezer: [],
    spareBags: [],
    photoUrl: r.photo_id ? photoUrl(r.photo_id) : null,
    shotCount: r.shot_count ?? undefined,
    avgRating: r.avg_rating ?? null,
    wellRatedShotCount: r.well_rated_count ?? undefined,
    cloneCount: r.clone_count ?? undefined,
  };
};

// Read out of the profile's JSON, which no schema guards.
const positiveOrNull = (v: unknown) => (typeof v === 'number' && v > 0 ? v : null);

export const toShot = (row: Row): Shot => {
  const r = row as ShotRow;
  return {
    id: r.id,
    userId: r.user_id,
    coffeeId: r.coffee_id ?? null,
    coffeeName: r.coffee_name ?? null,
    grinderId: r.grinder_id ?? null,
    grinderName: r.grinder_name ?? null,
    machineId: r.machine_id ?? null,
    machineName: r.machine_name ?? null,
    profileId: r.profile_id ?? null,
    profileName: r.profile_name ?? null,
    profileRatio: positiveOrNull(r.profile_ratio),
    profileDurationS: positiveOrNull(r.profile_duration_s),
    coffeeRoastLevel: r.coffee_roast_level ?? null,
    brewedAt: r.brewed_at,
    grindSetting: r.grind_setting ?? null,
    grindMicrons: r.grind_microns ?? null,
    doseG: r.dose_g,
    yieldG: r.yield_g,
    shotTimeS: r.shot_time_s,
    preInfusionS: r.pre_infusion_s ?? null,
    brewTempC: r.brew_temp_c ?? null,
    peakPressureBar: r.peak_pressure_bar ?? null,
    basket: r.basket ?? null,
    wdt: Boolean(r.wdt),
    rating: r.rating ?? null,
    tasteBalance: r.taste_balance ?? null,
    flavourNotes: jsonCol(r.flavour_notes, [] as string[]),
    notes: r.notes ?? null,
    milkDrink: r.milk_drink ?? null,
    latteArt: r.latte_art ?? null,
    photoUrl: r.photo_id ? photoUrl(r.photo_id) : null,
    createdAt: r.created_at,
  };
};

export const toShotCurve = (row: Row): ShotCurve => {
  const r = row as ShotCurveRow;
  return {
    stepS: r.step_s,
    pourS: r.pour_s,
    weightsG: jsonCol<number[]>(r.weights_g, []),
    plan: jsonCol<ShotCurve['plan']>(r.plan, null),
  };
};

// Older imports have none of these stored, but a push replays the settings from `source_wire` and the roaster used to be, so show them.
function withImportedSettings(profile: Es1Profile, sourceWire: unknown): Es1Profile {
  if (!profile) return profile;
  const original = jsonCol<{
    transition?: unknown;
    decliningTemp?: unknown;
    roasterName?: unknown;
  } | null>(sourceWire, null);
  if (!original) return profile;
  return {
    ...(isTransition(original.transition) ? { transition: original.transition } : {}),
    ...decliningTempFromWire(original.decliningTemp),
    ...(typeof original.roasterName === 'string' && original.roasterName
      ? { roasterName: original.roasterName }
      : {}),
    // Whatever was saved on the profile itself wins.
    ...profile,
  };
}

// The description column wins over the profile JSON: it is what the user last saved and what a push sends.
function withSavedDescription(profile: Es1Profile, description: unknown): Es1Profile {
  if (!profile) return profile;
  const { description: _stale, ...rest } = profile;
  return typeof description === 'string' && description ? { ...rest, description } : rest;
}

export const toProfile = (row: Row): BrewProfileRecord => {
  const r = row as ProfileRow;
  return {
    id: r.id,
    userId: r.user_id,
    name: r.name,
    description: r.description ?? null,
    isPublic: Boolean(r.is_public),
    profile: withSavedDescription(
      withImportedSettings(
        jsonCol<Es1Profile>(r.profile, null as unknown as Es1Profile),
        r.source_wire,
      ),
      r.description,
    ),
    syncState: r.sync_state,
    origin: r.origin ?? 'local',
    sourceDeviceId: r.source_device_id ?? null,
    fellowProfileId: r.fellow_profile_id ?? null,
    // An edit since the last push means the link loads an older profile than the one shown.
    shareLink: r.sync_state === 'pushed' ? (r.share_link ?? null) : null,
    lastPushedAt: r.last_pushed_at ?? null,
    machineState: r.machine_state ?? null,
    machineCheckedAt: r.machine_checked_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    ownerName: ownerPublicName(r),
  };
};

export const toChangelogEntry = (row: Row): ChangelogEntry => {
  const r = row as ChangelogRow;
  return {
    id: r.id,
    title: r.title,
    version: r.version ?? null,
    publishedOn: r.published_on,
    changes: jsonCol<ChangelogEntry['changes']>(r.changes, []),
    body: r.body ?? '',
    authorName: r.author_name ?? 'Mousetail',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
};
