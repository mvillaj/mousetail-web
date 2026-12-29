import type { Es1Profile } from './es1.ts';
import type { GrinderCalibration, GrinderScale } from './grinders.ts';
import type { MachineCapabilities, MachineLimits } from './machines.ts';
import type { LatteArtPattern, MilkDrink } from './values.ts';
import type { TempUnit } from './temp.ts';

export interface PublicUser {
  id: string;
  email: string;
  // What the app calls the user. May come from a username or the email prefix.
  displayName: string;
  // First and last name. Null when the user gave neither.
  realName: string | null;
  // Shown on shared items instead of the real name. Null falls back to the real name's initials, or ANONYMOUS_BREWER without one.
  username: string | null;
  // Opt-in: shared items show realName. Always false while realName is null.
  showRealName: boolean;
  createdAt: string;
  // May write changelog entries. Set by BREWLAB_ADMIN_EMAILS on the server.
  isAdmin: boolean;
  // When getting started was finished or skipped. Null sends the user there first.
  onboardedAt: string | null;
  // How temperatures are shown. Everything is stored and sent in Celsius.
  tempUnit: TempUnit;
  // The newest What's new announcement they have opened. Null when none.
  lastSeenAnnouncement: string | null;
  // The newest one a toast has told them about, whether or not they opened it. Null when none.
  lastPresentedAnnouncement: string | null;
}

// Profile plus bench in one round trip: the shell needs both to render.
export interface Me extends PublicUser {
  machines: Machine[];
}

export interface Grinder {
  id: string;
  userId: string;
  builtInId: string | null;
  name: string;
  burrType: string | null;
  scale: GrinderScale;
  calibration: GrinderCalibration;
  isDefault: boolean;
  notes: string | null;
  createdAt: string;
}

export interface Machine {
  id: string;
  userId: string;
  builtInId: string | null;
  name: string;
  capabilities: MachineCapabilities;
  limits: MachineLimits;
  isDefault: boolean;
  notes: string | null;
  createdAt: string;
}

export type RoastLevel = 'light' | 'medium-light' | 'medium' | 'medium-dark' | 'dark';
export type Process = 'washed' | 'natural' | 'honey' | 'anaerobic' | 'experimental' | 'other';

export interface Coffee {
  id: string;
  ownerId: string;
  ownerName: string;
  name: string;
  roaster: string;
  origin: string | null;
  region: string | null;
  producer: string | null;
  varietal: string | null;
  process: Process | null;
  roastLevel: RoastLevel | null;
  altitudeMasl: number | null;
  roastDate: string | null;
  tastingNotes: string[];
  url: string | null;
  notes: string | null;
  isPublic: boolean;
  clonedFromId: string | null;
  createdAt: string;
  // Owner-only: never filled in on someone else's view.
  pinnedAt: string | null;
  // Changed only via PUT/DELETE /coffees/:id/photo. A new photo gets a new URL, so it is cacheable.
  photoUrl: string | null;
  // Owner-only, like the pin. A null bagOpenedAt means the first bag, opened at createdAt.
  finishedAt: string | null;
  bagOpenedAt: string | null;
  // Owner-only: the current bag's freezer stints, oldest first. Empty for anyone else.
  freezer: FreezerStint[];
  // Owner-only, oldest added first; empty for anyone else.
  spareBags: SpareBag[];
  // Only on the owner's detail read.
  pastBags?: CoffeeBag[];
  // Aggregates, present on list/detail reads.
  shotCount?: number;
  avgRating?: number | null;
  // Shots rated DIALED_IN_MIN_RATING or higher; see isDialedIn.
  wellRatedShotCount?: number;
  cloneCount?: number;
  // On the public library for a signed-in viewer: the id of their clone of it, if they have one.
  myCloneId?: string | null;
}

export interface CoffeeBag {
  id: string;
  roastDate: string | null;
  openedAt: string;
  finishedAt: string;
  freezer: FreezerStint[];
}

// Ages from its own roast date, not the coffee's.
export interface SpareBag {
  id: string;
  roastDate: string | null;
  addedAt: string;
  freezer: FreezerStint[];
}

// Local calendar days. A null thawedOn means the bag is in the freezer now.
export interface FreezerStint {
  id: string;
  frozenOn: string;
  thawedOn: string | null;
}

// What a scale saw while a shot poured, and the pressure its profile asked for.
export interface ShotCurve {
  stepS: number;
  // From the start of the pour to the machine stopping. The scale can't see the shot's own start.
  pourS: number;
  // Every `stepS` from the start of the pour, on past the stop to the last drips.
  weightsG: number[];
  // As the profile was when the shot was logged.
  plan: Pick<Es1Profile, 'stages' | 'transition'> | null;
}

export interface Shot {
  id: string;
  userId: string;
  coffeeId: string | null;
  coffeeName?: string | null;
  grinderId: string | null;
  grinderName?: string | null;
  machineId: string | null;
  machineName?: string | null;
  profileId: string | null;
  profileName?: string | null;
  // The profile's recipe and run time, and the coffee's roast, as they are now. Reads fill these in.
  profileRatio?: number | null;
  profileDurationS?: number | null;
  coffeeRoastLevel?: RoastLevel | null;
  brewedAt: string;
  grindSetting: number | null;
  grindMicrons: number | null;
  doseG: number;
  yieldG: number;
  shotTimeS: number;
  preInfusionS: number | null;
  brewTempC: number | null;
  peakPressureBar: number | null;
  basket: string | null;
  wdt: boolean;
  rating: number | null;
  // -2 sour … 0 balanced … +2 bitter
  tasteBalance: number | null;
  flavourNotes: string[];
  notes: string | null;
  // The pour, set only via PUT /shots/:id/pour and PUT/DELETE /shots/:id/photo.
  milkDrink: MilkDrink | null;
  latteArt: LatteArtPattern | null;
  // A new photo gets a new URL, so it is cacheable.
  photoUrl: string | null;
  // Only on a shot read by itself, never in a list. Null without a scale.
  curve?: ShotCurve | null;
  createdAt: string;
}

export type ProfileOrigin = 'local' | 'factory' | 'drop' | 'custom';

export interface BrewProfileRecord {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  isPublic: boolean;
  profile: Es1Profile;
  syncState: 'local' | 'pushed' | 'stale';
  fellowProfileId: string | null;
  // A brew.link that opens the machine's copy in the Fellow app. Null while that copy is out of date.
  shareLink: string | null;
  lastPushedAt: string | null;
  // The machine's copy as last listed by Fellow, whatever was edited here. Null when not known.
  machineState: 'in_sync' | 'changed' | 'gone' | null;
  machineCheckedAt: string | null;
  // 'local' is authored here. Of machine origins only 'custom' is writable; the editor clones the rest.
  origin: ProfileOrigin;
  sourceDeviceId: string | null;
  createdAt: string;
  updatedAt: string;
  ownerName?: string;
}

// By device-id prefix: FS_ is espresso, FB_ is brewer.
export type FellowFamily = 'espresso' | 'brewer' | 'unknown';

export interface FellowDevice {
  id: string;
  displayName: string;
  model: string;
  family: FellowFamily;
  sku?: string | null;
  serialNumber?: string | null;
  firmware?: string;
  // ES1 reports `activeProfileId` (e.g. "2_mediumroast"); Aiden `ibSelectedProfileId` ("plocal1").
  activeProfileId?: string | null;
  enabledFlags?: string[];
  isConnected?: boolean;
  supportsEspressoProfiles: boolean;
  raw?: Record<string, unknown>;
}

export interface FellowConnectionStatus {
  // Until true, nothing else on the Fellow surface is reachable.
  optedIn: boolean;
  connected: boolean;
  // Fellow rejects the stored token; email and devices are kept so only the password is asked for.
  expired?: boolean;
  email?: string;
  devices: FellowDevice[];
  warning?: string;
}

// The client keys off this code, not the message, to offer sign-in again.
export const FELLOW_SESSION_EXPIRED = 'fellow_session_expired';
// The machine already has a profile by that name, so nothing was sent.
export const FELLOW_NAME_TAKEN = 'fellow_name_taken';
// The machine's copy was changed in the Fellow app since it was sent, so nothing was sent.
export const FELLOW_DRIFTED = 'fellow_drifted';

export type ChangeKind = 'new' | 'improved' | 'fixed';

export interface ChangelogEntry {
  id: string;
  title: string;
  version: string | null;
  // YYYY-MM-DD — the date the update is filed under, not when the row was written.
  publishedOn: string;
  changes: { kind: ChangeKind; text: string }[];
  // Free-form write-up. Blank lines separate paragraphs.
  body: string;
  authorName: string;
  createdAt: string;
  updatedAt: string;
}
