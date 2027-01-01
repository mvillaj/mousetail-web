import {
  createContext,
  useContext,
  useEffect,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { useAuth as useClerkAuth } from '@clerk/clerk-react';
import type { Machine, Me, PublicUser } from '@brewlab/shared';
import { DASHBOARD_REQUESTS } from '../pages/dashboardRequests';
import { api, clearCache, prefetch, setTokenGetter } from './api';
import { forgetCapabilities } from './lastCapabilities';

// Only an id: it says the local account exists, so prefetching can't race first-sight provisioning.
const ONBOARDED_KEY = 'brewlab.onboarded';

// Who was signed in on this device when it last loaded, if anyone: sign-out clears it.
function lastAccountHere(): string | null {
  try {
    return localStorage.getItem(ONBOARDED_KEY);
  } catch {
    return null;
  }
}

// Lets work for a signed-in visit start before sign-in has finished.
export function wasSignedInHere(): boolean {
  return lastAccountHere() != null;
}

function rememberOnboarded(clerkUserId: string | null) {
  try {
    if (clerkUserId) localStorage.setItem(ONBOARDED_KEY, clerkUserId);
    else localStorage.removeItem(ONBOARDED_KEY);
  } catch {
    // Private mode or blocked storage: the dashboard just loads after /auth/me.
  }
}

interface AuthState {
  // The local profile row, not the Clerk one — routes key off `users.id`.
  user: PublicUser | null;
  ready: boolean;
  // Clerk has a session, whether or not `/auth/me` has answered yet. Until Clerk loads, whether someone
  // was signed in here last time: enough to draw the app's frame, never to show anyone's data.
  signedIn: boolean;
  // Whose session it is by the same rule, as Clerk names them. Scopes what this device remembers.
  accountId: string | null;
  // Lets MachineProvider skip a second request. Null until loaded, and after sign-out.
  initialMachines: Machine[] | null;
  logout: () => void;
  // Swap in the profile the server returned after an account change.
  setUser: Dispatch<SetStateAction<PublicUser | null>>;
  // Getting started is done or skipped; stop sending them there.
  markOnboarded: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

// `/auth/me` maps the Clerk session to the local bench, provisioning it the first time.
export function AuthProvider({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, userId: clerkUserId, getToken, signOut } = useClerkAuth();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [initialMachines, setInitialMachines] = useState<Machine[] | null>(null);
  const [ready, setReady] = useState(false);
  const [accountBefore] = useState(lastAccountHere);

  // During render, not in an effect: child effects run first, so MachineProvider would fetch without a getter and 401.
  setTokenGetter(getToken);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      clearCache();
      // The session ended somewhere else: the next load goes straight to the landing page.
      rememberOnboarded(null);
      forgetCapabilities();
      setUser(null);
      setInitialMachines(null);
      setReady(true);
      return;
    }

    let cancelled = false;
    setReady(false);
    // A new session, maybe another account: nothing read for the last one carries over. Pages stay up
    // through this, so the user MUST go too, or they would keep drawing the last one's answers.
    setUser(null);
    setInitialMachines(null);
    clearCache();
    if (clerkUserId && window.location.pathname === '/' && lastAccountHere() === clerkUserId) {
      void prefetch(DASHBOARD_REQUESTS);
    }
    api<Me>('/auth/me')
      .then(({ machines, ...u }) => {
        if (cancelled) return;
        rememberOnboarded(u.onboardedAt != null ? (clerkUserId ?? null) : null);
        setInitialMachines(machines);
        setUser(u);
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, clerkUserId]);

  const value: AuthState = {
    user,
    ready,
    signedIn: isLoaded ? Boolean(isSignedIn) : accountBefore != null,
    accountId: isLoaded ? (clerkUserId ?? null) : accountBefore,
    initialMachines,
    logout: () => {
      setUser(null);
      setInitialMachines(null);
      clearCache();
      rememberOnboarded(null);
      forgetCapabilities();
      void signOut();
    },
    setUser,
    markOnboarded: async () => {
      setUser(await api<PublicUser>('/auth/me/onboarded', { method: 'POST' }));
      rememberOnboarded(clerkUserId ?? null);
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
