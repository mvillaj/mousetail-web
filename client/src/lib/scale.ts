import { SHOT_CURVE_STEP_S } from '@brewlab/shared';
import {
  COMMAND_CHARACTERISTIC,
  readWeight,
  SCALE_SERVICE,
  TARE,
  WEIGHT_CHARACTERISTIC,
} from './bookoo';
import { createShotDetector, type ScaleShot } from './shotDetector';

export type ScaleProblem = 'no-bluetooth' | 'unreachable' | 'lost' | 'tare-failed';

export type Pour = Pick<ScaleShot, 'startedAt'> & { weightsG: readonly number[] };

export interface ScaleState {
  status: 'off' | 'connecting' | 'on';
  problem: ScaleProblem | null;
  // What the connected scale calls itself, as the browser's list showed it.
  name: string | null;
  weightG: number | null;
  pouring: boolean;
  // The pour under way as weights every SHOT_CURVE_STEP_S. Empty when none is.
  trace: readonly number[];
  // When that pour began, on the readings' clock.
  pourStartedAt: number | null;
  // A shot has just finished, so its weight stays up until a tare, a reconnect or another pour.
  holding: boolean;
  // The scale was lost, and hasn't been reached again or let go.
  dropped: boolean;
  // A pour the scale was lost in. Only for showing: the cup went on filling, so it MUST NOT become a yield.
  interrupted: Pour | null;
  canTare: boolean;
  // The latest shot weighed and not yet logged.
  shot: ScaleShot | null;
}

const CONNECT_TIMEOUT_MS = 15_000;
const NO_TRACE: readonly number[] = [];
const OFF = {
  status: 'off',
  name: null,
  weightG: null,
  pouring: false,
  trace: NO_TRACE,
  pourStartedAt: null,
  holding: false,
  canTare: false,
} as const;

// A knock or a few beans is over sooner than this.
const SHOWS_AFTER_S = 3;
export const pourShows = (weightsG: readonly number[]) =>
  (weightsG.length - 1) * SHOT_CURVE_STEP_S >= SHOWS_AFTER_S;

let state: ScaleState = { ...OFF, problem: null, shot: null, dropped: false, interrupted: null };
// Kept while the page is open, so connecting again skips the browser's list.
let device: BluetoothDevice | null = null;
let detector = createShotDetector();
let command: BluetoothRemoteGATTCharacteristic | null = null;
let taring = false;
// The start of the pour last logged, which may still drip and be reported again.
let loggedPour: number | null = null;
// Changes on every connect and disconnect, so a connection given up on can't finish.
let attempt = 0;
const listeners = new Set<() => void>();

function update(next: Partial<ScaleState>) {
  state = { ...state, ...next };
  listeners.forEach((notify) => notify());
}

export const scaleState = () => state;

export function subscribeToScale(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}

// Chrome and Edge on a computer or Android. No browser on an iPhone or iPad, nor Safari or Firefox.
export const scaleSupported = () => navigator.bluetooth != null;

async function bluetoothAvailable() {
  try {
    return await navigator.bluetooth.getAvailability();
  } catch {
    // Can't tell, so nothing is claimed.
    return true;
  }
}

function onReading(this: BluetoothRemoteGATTCharacteristic) {
  const weightG = this.value ? readWeight(this.value) : null;
  if (state.status !== 'on' || weightG == null) return;
  const shot = detector.add(performance.now(), weightG);
  const unlogged = shot && shot.startedAt !== loggedPour ? { shot, holding: true } : null;
  const pour = detector.pourSoFar();
  const current = pour && pour.startedAt !== loggedPour ? pour : null;
  const trace = current?.weightsG ?? NO_TRACE;
  // A real pour takes over from the one held up, and from one cut short.
  const takesOver = pourShows(trace) ? { holding: false, interrupted: null } : null;
  update({
    weightG,
    pouring: detector.pouring,
    trace,
    pourStartedAt: current?.startedAt ?? null,
    ...takesOver,
    ...unlogged,
  });
}

function onLost() {
  // Also fires for a disconnect asked for here, which has already been dealt with.
  if (state.status !== 'on') return;
  attempt++;
  const { trace, pourStartedAt, interrupted } = state;
  const cutOff = pourStartedAt != null && pourShows(trace);
  update({
    ...OFF,
    problem: 'lost',
    dropped: true,
    interrupted: cutOff ? { startedAt: pourStartedAt, weightsG: trace } : interrupted,
  });
}

// Null for a scale that takes no commands.
async function commandsOf(service: BluetoothRemoteGATTService) {
  try {
    return await service.getCharacteristic(COMMAND_CHARACTERISTIC);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotFoundError') return null;
    throw err;
  }
}

async function listen(scale: BluetoothDevice) {
  if (!scale.gatt) throw new Error('This device has no Bluetooth services');
  const server = await scale.gatt.connect();
  const service = await server.getPrimaryService(SCALE_SERVICE);
  const weight = await service.getCharacteristic(WEIGHT_CHARACTERISTIC);
  weight.addEventListener('characteristicvaluechanged', onReading);
  await weight.startNotifications();
  return commandsOf(service);
}

function timeout(ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The scale did not answer')), ms);
  });
  return { expired, clear: () => clearTimeout(timer) };
}

// Opens the browser's list of scales the first time. MUST be called from a press.
export async function connectScale(): Promise<void> {
  if (state.status !== 'off') return;
  const mine = ++attempt;
  update({ status: 'connecting', problem: null });

  if (!device) {
    try {
      device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [SCALE_SERVICE] }, { namePrefix: 'BOOKOO' }],
        optionalServices: [SCALE_SERVICE],
      });
    } catch (err) {
      // Closing the list is the same error as having no Bluetooth to list with. Only the second is a problem.
      const closed = err instanceof DOMException && err.name === 'NotFoundError';
      const available = await bluetoothAvailable();
      if (mine !== attempt) return;
      const problem = closed ? null : 'unreachable';
      update({ ...OFF, problem: available ? problem : 'no-bluetooth' });
      return;
    }
    if (mine !== attempt) return;
  }

  const scale = device;
  const limit = timeout(CONNECT_TIMEOUT_MS);
  try {
    const commands = await Promise.race([listen(scale), limit.expired]);
    if (mine !== attempt) return;
    // Lost between answering and now, before onLost would count it.
    if (!scale.gatt?.connected) throw new Error('The scale disconnected');
    scale.addEventListener('gattserverdisconnected', onLost);
    detector = createShotDetector();
    command = commands;
    update({ status: 'on', name: scale.name ?? null, canTare: command != null, dropped: false });
  } catch {
    if (mine !== attempt) return;
    // The next press opens the list again, in case this was the wrong device.
    device = null;
    scale.gatt?.disconnect();
    update({ ...OFF, problem: 'unreachable' });
  } finally {
    limit.clear();
  }
}

export function disconnectScale() {
  attempt++;
  if (state.status !== 'off' || state.problem || state.dropped)
    update({ ...OFF, problem: null, dropped: false, interrupted: null });
  device?.gatt?.disconnect();
}

// Zeroes the scale and shows its live weight again. A captured shot isn't touched.
export async function tareScale(): Promise<void> {
  // The scale takes one command at a time.
  if (!command || state.status !== 'on' || taring) return;
  const mine = attempt;
  taring = true;
  try {
    // Bookoo doesn't say which kind of write it expects, so the scale's own word is taken.
    if (command.properties.write) await command.writeValueWithResponse(TARE);
    else await command.writeValueWithoutResponse(TARE);
    if (mine === attempt) update({ holding: false, problem: null });
  } catch {
    if (mine === attempt) update({ problem: 'tare-failed' });
  } finally {
    taring = false;
  }
}

// So a logged shot can't fill in the next one. A later pour, weighed while it was written up, is kept.
// Null for a shot logged without the scale's.
export function scaleShotLogged(shot: ScaleShot | null) {
  if (shot) loggedPour = shot.startedAt;
  if (state.interrupted) update({ interrupted: null });
  if (shot && state.shot?.startedAt === shot.startedAt) clearScaleShot();
}

export function clearScaleShot() {
  if (state.shot) update({ shot: null, holding: false });
}
