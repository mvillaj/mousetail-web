// A spec is a capability descriptor: `profiling` gates the profile studio, `cloud` gates pushing.

import { ES1_LIMITS } from './es1.ts';

// How a machine runs a shot, and where its profiles can be sent.
export interface MachineCapabilities {
  // `pressure`: timed phases that each target a pressure. `none`: nothing to author.
  profiling: 'none' | 'pressure';
  // The vendor cloud a profile can be pushed to, if any.
  cloud: 'fellow' | null;
}

// Only what a shot needs; profile bounds stay in ES1_LIMITS.
export interface MachineLimits {
  tempC: { min: number; max: number };
  maxPressureBar: number;
}

export interface MachineSpec {
  id: string;
  brand: string;
  model: string;
  capabilities: MachineCapabilities;
  limits: MachineLimits;
  notes?: string;
}

export const BUILT_IN_MACHINES: MachineSpec[] = [
  {
    id: 'fellow-es1',
    brand: 'Fellow',
    model: 'Espresso Series 1',
    capabilities: { profiling: 'pressure', cloud: 'fellow' },
    // From ES1_LIMITS so the profile studio and the shot log never disagree.
    limits: {
      tempC: { min: ES1_LIMITS.tempC.min, max: ES1_LIMITS.tempC.max },
      maxPressureBar: ES1_LIMITS.pressureBar.max,
    },
    notes:
      'Profiles run as ordered, timed phases; each targets a pressure and the machine modulates flow to hold it.',
  },
  {
    id: 'generic-espresso',
    brand: 'Generic',
    model: 'Espresso machine',
    capabilities: { profiling: 'none', cloud: null },
    // Deliberately wide, from a lever pulled cool to a temperature-surfed single boiler.
    limits: { tempC: { min: 80, max: 105 }, maxPressureBar: 15 },
    notes:
      'Everything the logbook does, minus the profile studio. Pick this if your machine is not listed.',
  },
];

export const MACHINES_BY_ID: Record<string, MachineSpec> = Object.fromEntries(
  BUILT_IN_MACHINES.map((m) => [m.id, m]),
);

// A machine as it sits on a user's bench: a spec, or a hand-rolled equivalent.
export interface UserMachineLike {
  builtInId?: string | null;
  name: string;
  capabilities: MachineCapabilities;
  limits: MachineLimits;
}

export function specToUserMachine(spec: MachineSpec): UserMachineLike {
  return {
    builtInId: spec.id,
    name: `${spec.brand} ${spec.model}`,
    capabilities: { ...spec.capabilities },
    limits: { tempC: { ...spec.limits.tempC }, maxPressureBar: spec.limits.maxPressureBar },
  };
}

// The capabilities of a user with no machine at all: the plain logbook.
export const NO_MACHINE_CAPABILITIES: MachineCapabilities = { profiling: 'none', cloud: null };

// Falls back to the first machine so deleting the default never leaves a temperature field rejecting everything.
export function activeMachine<T extends { isDefault: boolean }>(machines: T[]): T | null {
  return machines.find((m) => m.isDefault) ?? machines[0] ?? null;
}

export function capabilitiesOf(machine: UserMachineLike | null | undefined): MachineCapabilities {
  return machine?.capabilities ?? NO_MACHINE_CAPABILITIES;
}
