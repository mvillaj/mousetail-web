// By device-id prefix: FS_ is espresso, FB_ is brewer.
export type DeviceFamily = 'espresso' | 'brewer' | 'unknown';

export interface FellowDevice {
  id: string;
  displayName: string;
  model: string;
  family: DeviceFamily;
  sku: string | null;
  serialNumber: string | null;
  firmware?: string;
  // ES1 reports `activeProfileId` (e.g. "2_mediumroast"); Aiden `ibSelectedProfileId` ("plocal1").
  activeProfileId: string | null;
  enabledFlags: string[];
  isConnected: boolean;
  // Kept verbatim: it is how undocumented fields get discovered.
  raw: Record<string, unknown>;
}

// Same discriminator as classifyDevice, for the paths that only receive an id.
export function isEspressoDeviceId(deviceId: string): boolean {
  return deviceId.startsWith('FS_');
}

// By id prefix (FB_ brewer, FS_ espresso), corroborated by sku and deviceType; anything else is 'unknown', never guessed.
export function classifyDevice(raw: Record<string, unknown>): {
  family: DeviceFamily;
  model: string;
} {
  const id = String(raw.id ?? '');
  const sku = String(raw.sku ?? '');
  const displayName = String(raw.displayName ?? '');
  const deviceType = String(raw.deviceType ?? '');

  const espressoSignals =
    Number(id.startsWith('FS_')) +
    Number(/^1SSE/i.test(sku)) +
    Number(deviceType === 'Solo') +
    Number(/espresso|series\s*1/i.test(displayName));
  const brewerSignals =
    Number(id.startsWith('FB_')) + Number(/^EBRWS/i.test(sku)) + Number(/aiden/i.test(displayName));

  if (espressoSignals >= 2) return { family: 'espresso', model: 'Espresso Series 1' };
  if (brewerSignals >= 2) return { family: 'brewer', model: 'Aiden' };
  return { family: 'unknown', model: sku || deviceType || 'unknown' };
}

export function normaliseDevice(raw: Record<string, unknown>): FellowDevice {
  const { family, model } = classifyDevice(raw);
  return {
    id: String(raw.id),
    displayName: (raw.displayName as string) ?? 'Fellow device',
    model,
    family,
    sku: (raw.sku as string) ?? null,
    serialNumber: (raw.serialNumber as string) ?? null,
    firmware: raw.firmwareVersion as string | undefined,
    activeProfileId: (raw.activeProfileId as string) ?? (raw.ibSelectedProfileId as string) ?? null,
    enabledFlags: Array.isArray(raw.enabledFlags) ? (raw.enabledFlags as string[]) : [],
    isConnected: raw.isConnected === true,
    raw,
  };
}
