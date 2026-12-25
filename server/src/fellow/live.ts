import {
  isTransition,
  PROFILE_NAME_MAX,
  sameProfileName,
  type Es1Profile,
  type FellowDevice,
} from '@brewlab/shared';
import {
  createFellowClient,
  CUSTOM_FOLDER,
  FellowApiError,
  isEspressoDeviceId,
  isMachineText,
  isSessionExpired,
  toMachineText,
  type Es1WireProfile,
  type Es1WireProfileRead,
} from 'fellow-es1';
import type { FellowClient, PushResult } from './types';

// Mousetail's side of the Fellow integration: its profile model on the wire, and what the user reads.

const fellow = createFellowClient({
  host: process.env.FELLOW_API_HOST,
  // Load-bearing: Fellow's API is picky about it, so this stays server-side.
  userAgent: process.env.FELLOW_USER_AGENT ?? 'Fellow/5 CFNetwork/1568.300.101 Darwin/24.2.0',
});

// Held constant: never varied from the app. `adaptive` looks Fellow-authored, not a user control.
const OBSERVED_DEFAULTS = {
  adaptive: false,
  decliningTemp: 'off',
  transition: 'smooth',
} as const;

// Captured default. The grind scale is unknown: captured values run 0 to 2 in tenths, and every
// factory profile is 0, which suggests a relative offset rather than an absolute setting.
const DEFAULT_GRIND_SIZE = 2;

// Infusion and ramp-down carry no flow on the wire; assumed when reading a profile back.
const ASSUMED_INFUSION_FLOW_ML_S = 4.5;

// Wire fields our model can't hold; an import replays its original so a write doesn't pin them to OBSERVED_DEFAULTS.
export type PreservedWireFields = Pick<Es1WireProfile, 'adaptive' | 'decliningTemp' | 'transition'>;

export function preservedFrom(
  wire: Es1WireProfileRead | null | undefined,
): PreservedWireFields | null {
  if (!wire) return null;
  return {
    adaptive: wire.adaptive,
    decliningTemp: wire.decliningTemp,
    transition: wire.transition,
  };
}

// Cut back to the limit if a stand-in made it longer; a name of nothing but dropped characters still needs one.
function machineTitle(name: string): string {
  if (isMachineText(name)) return name;
  return toMachineText(name).slice(0, PROFILE_NAME_MAX).trimEnd() || 'Profile';
}

// A profile on the machine already shown under the name this one would be sent as, other than the one it replaces.
export function machineNameClash(
  name: string,
  onMachine: unknown[],
  replacingId?: string | null,
): Es1WireProfileRead | null {
  const title = machineTitle(name);
  return (
    (onMachine as Es1WireProfileRead[]).find(
      (w) =>
        w &&
        typeof w === 'object' &&
        !w.deletedAt &&
        String(w.id) !== replacingId &&
        typeof w.title === 'string' &&
        sameProfileName(w.title, title),
    ) ?? null
  );
}

export function toEs1Payload(
  profile: Es1Profile,
  preserved?: PreservedWireFields | null,
): Es1WireProfile {
  const preInfusion = profile.stages.find((s) => s.kind === 'preinfusion');
  const rampDown = profile.stages.find((s) => s.kind === 'rampdown');
  const infusion = profile.stages
    .filter((s) => s.kind === 'infusion')
    .map((s) => ({ duration: s.durationS, pressure: s.pressureBar }));

  return {
    title: machineTitle(profile.name),
    notes: toMachineText(profile.description ?? ''),
    grindSize: profile.grindSize ?? DEFAULT_GRIND_SIZE,
    dose: profile.doseG,
    ratio: profile.ratio,
    temperature: profile.brewTempC,
    // Sent even when disabled: otherwise Fellow fills 3 bar / 4.5 ml/s / 5 s over the user's settings.
    preInfusionEnabled: Boolean(preInfusion),
    // Whole bar: Fellow refuses a fraction. describePayloadLoss reports the rounding.
    preInfusionHoldPressure: preInfusion ? Math.round(preInfusion.pressureBar) : 3,
    preInfusionFillFlowRate: preInfusion?.flowLimitMlS ?? 4.5,
    preInfusionDuration: preInfusion?.durationS ?? 5,
    infusion,
    rampDownEnabled: Boolean(rampDown),
    rampDownEndPressure: rampDown?.endPressureBar ?? null,
    rampDownDuration: rampDown?.durationS ?? null,
    folder: CUSTOM_FOLDER,
    settingsVersion: Math.floor(Date.now() / 1000),
    // Defaults first so a preserved original wins.
    ...OBSERVED_DEFAULTS,
    ...(preserved ?? {}),
    // The profile owns the roaster, so a stored original's is ignored and an empty one clears it.
    roasterName: profile.roasterName ? toMachineText(profile.roasterName) : null,
    // Both are editable, so the profile beats the original.
    ...(profile.transition ? { transition: profile.transition } : {}),
    ...(profile.decliningTemp === undefined
      ? {}
      : { decliningTemp: profile.decliningTemp ? 'on' : 'off' }),
  };
}

// "on" / "off" -> a boolean; anything else is left off for the preserved original to carry.
export function decliningTempFromWire(value: unknown): { decliningTemp?: boolean } {
  return value === 'on' || value === 'off' ? { decliningTemp: value === 'on' } : {};
}

// The ramp-down becomes a stage from the final infusion pressure down to `rampDownEndPressure`.
export function fromEs1Wire(wire: Es1WireProfileRead): Es1Profile {
  const stages: Es1Profile['stages'] = [];

  if (wire.preInfusionEnabled) {
    stages.push({
      id: `${wire.id}-pi`,
      kind: 'preinfusion',
      label: 'Pre-infusion',
      durationS: wire.preInfusionDuration,
      pressureBar: wire.preInfusionHoldPressure,
      endPressureBar: wire.preInfusionHoldPressure,
      flowLimitMlS: wire.preInfusionFillFlowRate,
    });
  }

  const steps = Array.isArray(wire.infusion) ? wire.infusion : [];
  steps.forEach((step, i) => {
    stages.push({
      id: `${wire.id}-in${i}`,
      kind: 'infusion',
      label: steps.length > 1 ? `Infusion ${i + 1}` : 'Infusion',
      durationS: step.duration,
      pressureBar: step.pressure,
      endPressureBar: step.pressure,
      flowLimitMlS: ASSUMED_INFUSION_FLOW_ML_S,
    });
  });

  if (wire.rampDownEnabled && wire.rampDownDuration != null && wire.rampDownEndPressure != null) {
    stages.push({
      id: `${wire.id}-rd`,
      kind: 'rampdown',
      label: 'Ramp down',
      durationS: wire.rampDownDuration,
      pressureBar: steps.at(-1)?.pressure ?? wire.rampDownEndPressure,
      endPressureBar: wire.rampDownEndPressure,
      flowLimitMlS: ASSUMED_INFUSION_FLOW_ML_S,
    });
  }

  return {
    id: wire.id,
    name: wire.title,
    description: wire.notes || undefined,
    roasterName: wire.roasterName || undefined,
    doseG: wire.dose,
    ratio: wire.ratio,
    brewTempC: wire.temperature,
    grindSize: wire.grindSize,
    // A value we don't know is left off, so the preserved original carries it.
    ...(isTransition(wire.transition) ? { transition: wire.transition } : {}),
    ...decliningTempFromWire(wire.decliningTemp),
    stages,
  };
}

// The longest notes Fellow is known to accept: its own Dark Roast. Its real limit is unpublished.
const FELLOW_NOTES_KNOWN_MAX = 542;

// What the machine won't receive. Infusion flowLimitMlS is a placeholder the editor never shows, so it is not reported.
export function describePayloadLoss(profile: Es1Profile): string[] {
  const loss: string[] = [];

  if (!isMachineText(profile.name)) {
    loss.push(
      `The ES1 shows only plain letters and punctuation, so the name is sent as "${machineTitle(profile.name)}".`,
    );
  }
  if (!isMachineText(profile.description ?? '')) {
    loss.push(
      'The ES1 shows only plain letters and punctuation, so accents and symbols in the notes are simplified.',
    );
  }
  if (!isMachineText(profile.roasterName ?? '')) {
    loss.push(
      'The ES1 shows only plain letters and punctuation, so accents and symbols in the roaster are simplified.',
    );
  }
  const notesLength = toMachineText(profile.description ?? '').length;
  if (notesLength > FELLOW_NOTES_KNOWN_MAX) {
    loss.push(
      `Fellow doesn't publish a limit on notes. These run to ${notesLength} characters, past the ${FELLOW_NOTES_KNOWN_MAX} of Fellow's longest own profile, so if Fellow refused the send, shorten them first.`,
    );
  }

  const sloped = profile.stages.filter(
    (s) => s.kind === 'infusion' && s.endPressureBar !== s.pressureBar,
  );
  if (sloped.length) {
    loss.push(
      `${sloped.length} infusion stage(s) slope in pressure. The ES1 takes flat steps, so each is sent at its start pressure — split it into successive flat stages to keep the curve, the way the factory Lever profile does.`,
    );
  }

  if (profile.stages.filter((s) => s.kind === 'rampdown').length > 1) {
    loss.push('The ES1 supports a single ramp-down. Only the first will be sent.');
  }

  const pi = profile.stages.find((s) => s.kind === 'preinfusion');
  if (pi && !Number.isInteger(pi.pressureBar)) {
    loss.push(
      `Pre-infusion holds ${pi.pressureBar} bar; the machine takes whole bar, so ${Math.round(pi.pressureBar)} is sent.`,
    );
  }
  if (pi && (pi.durationS < 1 || pi.durationS > 120)) {
    loss.push(`Pre-infusion is ${pi.durationS}s; the machine accepts 1-120s.`);
  }
  if (pi && (pi.flowLimitMlS < 1 || pi.flowLimitMlS > 6.5)) {
    loss.push(`Pre-infusion fill flow is ${pi.flowLimitMlS} ml/s; the machine accepts 1-6.5.`);
  }

  return loss;
}

// After the route fix, a 404 means something genuinely changed, so say so.
function explainFailure(err: unknown, deviceId: string): string {
  if (!(err instanceof FellowApiError)) return `Could not reach Fellow: ${(err as Error).message}`;
  const body = err.body as { message?: unknown } | null | undefined;
  const deviceMissing =
    err.status === 404 && /device could not be found/i.test(String(body?.message ?? ''));

  if (deviceMissing && isEspressoDeviceId(deviceId)) {
    return (
      `Fellow does not recognise ${deviceId} under /v2/solo. That path came from a capture of ` +
      'the iOS app, so a 404 here means the route moved or the device is registered elsewhere. ' +
      'Re-capture before touching the payload.'
    );
  }
  if (deviceMissing) return `Fellow does not recognise device ${deviceId}.`;
  if (isSessionExpired(err)) return SESSION_EXPIRED_MESSAGE;
  return `Fellow rejected the profile (${err.status}): ${err.reason ?? err.message}`;
}

function failedPush(err: unknown, deviceId: string): PushResult {
  return {
    ok: false,
    message: explainFailure(err, deviceId),
    sessionExpired: isSessionExpired(err),
  };
}

// Names the one fix, which needs only the password: the connection is kept.
export const SESSION_EXPIRED_MESSAGE =
  'Your Fellow sign-in has expired. Enter your Fellow password on the Fellow page to reconnect.';

// Fellow answers bad credentials with 400 UNIDENTIFIED_CUSTOMER, so any 4xx but 429 reads as bad credentials.
export function explainLoginFailure(err: unknown): string {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status !== 'number') return "Couldn't reach Fellow. Try again in a moment.";
  if (status === 429) return 'Too many sign-in attempts. Wait a few minutes and try again.';
  if (status >= 400 && status < 500) {
    return "That email and password didn't work with Fellow. Check them and try again.";
  }
  return "Fellow couldn't sign you in right now. Try again in a moment.";
}

export const liveFellowClient: FellowClient = {
  login: (email, password) => fellow.login(email, password),
  refresh: (session) => fellow.refresh(session),
  signOut: (session) => fellow.signOut(session),

  async listDevices(session): Promise<FellowDevice[]> {
    const devices = await fellow.listDevices(session);
    return devices.map((d) => ({ ...d, supportsEspressoProfiles: d.family === 'espresso' }));
  },

  listProfiles: (session, deviceId) => fellow.listProfiles(session, deviceId),

  async updateProfile(session, deviceId, fellowProfileId, profile, preserved): Promise<PushResult> {
    try {
      const updated = await fellow.updateProfile(
        session,
        deviceId,
        fellowProfileId,
        toEs1Payload(profile, preserved),
      );
      return {
        ok: true,
        fellowProfileId: String(updated?.id ?? fellowProfileId),
        raw: updated,
        message: `Updated "${profile.name}" on the machine.`,
      };
    } catch (err) {
      return failedPush(err, deviceId);
    }
  },

  async pushProfile(session, deviceId, profile, preserved): Promise<PushResult> {
    try {
      const created = await fellow.createProfile(
        session,
        deviceId,
        toEs1Payload(profile, preserved),
      );
      return {
        ok: true,
        fellowProfileId: String(created?.id ?? ''),
        raw: created,
        message: `Pushed "${profile.name}" to Fellow.`,
      };
    } catch (err) {
      return failedPush(err, deviceId);
    }
  },

  shareProfile: (session, deviceId, fellowProfileId) =>
    fellow.shareProfile(session, deviceId, fellowProfileId),
  deleteProfile: (session, deviceId, fellowProfileId) =>
    fellow.deleteProfile(session, deviceId, fellowProfileId),
  setActiveProfile: (session, deviceId, fellowProfileId) =>
    fellow.setActiveProfile(session, deviceId, fellowProfileId),
};
