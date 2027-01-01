import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  activeMachine,
  capabilitiesOf,
  NO_MACHINE_CAPABILITIES,
  type Machine,
  type MachineCapabilities,
} from '@brewlab/shared';
import { api } from './api';
import { useAuth } from './auth';
import { rememberCapabilities } from './lastCapabilities';

// Fetched once for nav and shot form; capabilities come from the default machine, which the shot form pre-selects.
interface MachineState {
  machines: Machine[];
  active: Machine | null;
  capabilities: MachineCapabilities;
  ready: boolean;
  reload: () => Promise<void>;
}

const Ctx = createContext<MachineState | null>(null);

export function MachineProvider({ children }: { children: ReactNode }) {
  const { user, accountId, initialMachines } = useAuth();
  const userId = user?.id ?? null;
  const [machines, setMachines] = useState<Machine[]>([]);
  // Whose bench this is: null signed out, undefined before any load. A plain boolean let a deep link render before the bench arrived.
  const [loadedFor, setLoadedFor] = useState<string | null | undefined>(undefined);

  // Only the latest load may land: the account can change while one is out.
  const latest = useRef(0);

  const reload = async () => {
    const ticket = ++latest.current;
    if (!userId) {
      setMachines([]);
      setLoadedFor(null);
      return;
    }
    let next: Machine[] = [];
    try {
      next = await api<Machine[]>('/machines');
      if (ticket === latest.current) {
        rememberCapabilities(accountId, capabilitiesOf(activeMachine(next)));
      }
    } catch {
      // Unreadable means empty: degrade to the plain logbook.
    }
    if (ticket !== latest.current) return;
    setMachines(next);
    setLoadedFor(userId);
  };

  // The first load reuses /auth/me's bench. Keyed on the user so an account update doesn't reload it.
  const load = useEffectEvent(() => {
    if (userId && initialMachines) {
      latest.current += 1;
      rememberCapabilities(accountId, capabilitiesOf(activeMachine(initialMachines)));
      setMachines(initialMachines);
      setLoadedFor(userId);
      return;
    }
    void reload();
  });
  useEffect(() => load(), [userId]);

  const ready = loadedFor === userId;

  const active = activeMachine(machines);
  const value: MachineState = {
    machines,
    active,
    capabilities: active ? capabilitiesOf(active) : NO_MACHINE_CAPABILITIES,
    ready,
    reload,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMachines(): MachineState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useMachines must be used inside MachineProvider');
  return ctx;
}
