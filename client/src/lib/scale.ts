import { readWeight, SCALE_SERVICE, WEIGHT_CHARACTERISTIC } from './bookoo';
import { createShotDetector, type ScaleShot } from './shotDetector';

export type ScaleProblem = 'no-bluetooth' | 'unreachable' | 'lost';

export interface ScaleState {
  status: 'off' | 'connecting' | 'on';
  problem: ScaleProblem | null;
  // What the connected scale calls itself, as the browser's list showed it.
  name: string | null;
  weightG: number | null;
  pouring: boolean;
  // The pour under way as weights every SHOT_CURVE_STEP_S. Empty when none is.
  trace: readonly number[];
  // The latest shot weighed and not yet logged.
  shot: ScaleShot | null;
}

const CONNECT_TIMEOUT_MS = 15_000;
const NO_TRACE: readonly number[] = [];
const OFF = { status: 'off', name: null, weightG: null, pouring: false, trace: NO_TRACE } as const;

let state: ScaleState = { ...OFF, problem: null, shot: null };
// Kept while the page is open, so connecting again skips the browser's list.
let device: BluetoothDevice | null = null;
let detector = createShotDetector();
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
  const unlogged = shot && shot.startedAt !== loggedPour ? { shot } : null;
  const pour = detector.pourSoFar();
  const trace = pour && pour.startedAt !== loggedPour ? pour.weightsG : NO_TRACE;
  update({ weightG, pouring: detector.pouring, trace, ...unlogged });
}

function onLost() {
  // Also fires for a disconnect asked for here, which has already been dealt with.
  if (state.status !== 'on') return;
  attempt++;
  update({ ...OFF, problem: 'lost' });
}

async function listen(scale: BluetoothDevice) {
  if (!scale.gatt) throw new Error('This device has no Bluetooth services');
  const server = await scale.gatt.connect();
  const service = await server.getPrimaryService(SCALE_SERVICE);
  const weight = await service.getCharacteristic(WEIGHT_CHARACTERISTIC);
  weight.addEventListener('characteristicvaluechanged', onReading);
  await weight.startNotifications();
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
    await Promise.race([listen(scale), limit.expired]);
    if (mine !== attempt) return;
    // Lost between answering and now, before onLost would count it.
    if (!scale.gatt?.connected) throw new Error('The scale disconnected');
    scale.addEventListener('gattserverdisconnected', onLost);
    detector = createShotDetector();
    update({ status: 'on', name: scale.name ?? null });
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
  if (state.status !== 'off' || state.problem) update({ ...OFF, problem: null });
  device?.gatt?.disconnect();
}

// So a logged shot can't fill in the next one. A later pour, weighed while it was written up, is kept.
export function scaleShotLogged(shot: ScaleShot) {
  loggedPour = shot.startedAt;
  if (state.shot?.startedAt === shot.startedAt) clearScaleShot();
}

export function clearScaleShot() {
  if (state.shot) update({ shot: null });
}
