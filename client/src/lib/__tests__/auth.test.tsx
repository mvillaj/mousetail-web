import { act, render, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DASHBOARD_REQUESTS } from '../../pages/dashboardRequests';
import { clearCache, prefetch } from '../api';
import { AuthProvider, useAuth } from '../auth';
import { lastCapabilities, rememberCapabilities } from '../lastCapabilities';

const signOut = vi.fn();
let clerk = { isLoaded: true, isSignedIn: true, userId: 'user_clerk_1' };
vi.mock('@clerk/clerk-react', () => ({
  useAuth: () => ({
    ...clerk,
    getToken: async () => 'tok',
    signOut,
  }),
}));

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  prefetch: vi.fn(),
  clearCache: vi.fn(),
}));

const ME = {
  id: 'usr_1',
  displayName: 'Ada Lovelace',
  onboardedAt: '2026-01-01T00:00:00.000Z',
  machines: [],
};

function stubMe(me: object) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(me), { status: 200 })),
  );
}

let auth: ReturnType<typeof useAuth>;
function Probe() {
  const value = useAuth();
  useEffect(() => {
    auth = value;
  });
  return null;
}
const renderAuth = () =>
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );

beforeEach(() => {
  clerk = { isLoaded: true, isSignedIn: true, userId: 'user_clerk_1' };
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.mocked(prefetch).mockClear();
  vi.mocked(clearCache).mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// Prefetch only for an account this browser saw onboard: a new one is still being provisioned by /auth/me.
describe('AuthProvider prefetch', () => {
  it('starts the dashboard requests for a returning brewer on /', async () => {
    localStorage.setItem('brewlab.onboarded', 'user_clerk_1');
    stubMe(ME);
    renderAuth();
    expect(prefetch).toHaveBeenCalledWith(DASHBOARD_REQUESTS);
    await waitFor(() => expect(auth.ready).toBe(true));
  });

  it('does not for an account it has not seen onboarded', async () => {
    stubMe(ME);
    renderAuth();
    await waitFor(() => expect(auth.ready).toBe(true));
    expect(prefetch).not.toHaveBeenCalled();
  });

  it('does not for a different account than the one remembered', async () => {
    localStorage.setItem('brewlab.onboarded', 'user_someone_else');
    stubMe(ME);
    renderAuth();
    await waitFor(() => expect(auth.ready).toBe(true));
    expect(prefetch).not.toHaveBeenCalled();
  });

  it('does not off the dashboard', async () => {
    localStorage.setItem('brewlab.onboarded', 'user_clerk_1');
    window.history.replaceState(null, '', '/shots');
    stubMe(ME);
    renderAuth();
    await waitFor(() => expect(auth.ready).toBe(true));
    expect(prefetch).not.toHaveBeenCalled();
  });

  it('remembers an onboarded account once /auth/me says so', async () => {
    stubMe(ME);
    renderAuth();
    await waitFor(() => expect(auth.ready).toBe(true));
    expect(localStorage.getItem('brewlab.onboarded')).toBe('user_clerk_1');
  });

  it('forgets it for an account still to get started', async () => {
    localStorage.setItem('brewlab.onboarded', 'user_clerk_1');
    stubMe({ ...ME, onboardedAt: null });
    renderAuth();
    await waitFor(() => expect(auth.ready).toBe(true));
    expect(localStorage.getItem('brewlab.onboarded')).toBeNull();
  });

  it('drops remembered answers and the flag on sign-out', async () => {
    stubMe(ME);
    renderAuth();
    await waitFor(() => expect(auth.ready).toBe(true));
    vi.mocked(clearCache).mockClear();
    act(() => auth.logout());
    expect(clearCache).toHaveBeenCalled();
    expect(localStorage.getItem('brewlab.onboarded')).toBeNull();
    expect(signOut).toHaveBeenCalled();
  });
});

// What a reload may draw before Clerk and /auth/me have answered.
describe('what the last visit left', () => {
  const NONE = { profiling: 'none', cloud: null };
  const ES1 = { profiling: 'pressure', cloud: 'fellow' } as const;

  it('counts as signed in until Clerk loads, for a device someone was signed in on', () => {
    clerk = { ...clerk, isLoaded: false, isSignedIn: false };
    renderAuth();
    expect(auth.signedIn).toBe(false);

    localStorage.setItem('brewlab.onboarded', 'user_clerk_1');
    renderAuth();
    expect(auth).toMatchObject({
      signedIn: true,
      ready: false,
      user: null,
      accountId: 'user_clerk_1',
    });
  });

  it('takes Clerk’s word once it loads, and forgets a session that has ended', async () => {
    localStorage.setItem('brewlab.onboarded', 'user_clerk_1');
    rememberCapabilities('user_clerk_1', ES1);
    clerk = { ...clerk, isLoaded: true, isSignedIn: false };
    renderAuth();
    await waitFor(() => expect(auth.ready).toBe(true));
    expect(auth.signedIn).toBe(false);
    expect(localStorage.getItem('brewlab.onboarded')).toBeNull();
    expect(lastCapabilities('user_clerk_1')).toEqual(NONE);
  });

  it('forgets the menu’s bench on sign-out', async () => {
    rememberCapabilities('user_clerk_1', ES1);
    stubMe(ME);
    renderAuth();
    await waitFor(() => expect(auth.ready).toBe(true));
    act(() => auth.logout());
    expect(lastCapabilities('user_clerk_1')).toEqual(NONE);
  });
});

// Pages stay mounted through sign-in, so a user left in place would go on drawing their own answers.
it('drops the last account the moment the session is another’s', async () => {
  stubMe(ME);
  const { rerender } = renderAuth();
  await waitFor(() => expect(auth.user?.id).toBe('usr_1'));

  vi.stubGlobal('fetch', () => new Promise(() => {}));
  vi.mocked(clearCache).mockClear();
  clerk = { ...clerk, userId: 'user_clerk_2' };
  rerender(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  expect(auth).toMatchObject({
    user: null,
    initialMachines: null,
    ready: false,
    accountId: 'user_clerk_2',
  });
  expect(clearCache).toHaveBeenCalled();
});
