import { Suspense } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STOCK_PROFILES, type BrewProfileRecord } from '@brewlab/shared';
import ProfilePage from '../ProfilePage';

const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ user: session.signedIn ? { id: 'usr_me', displayName: 'Ada' } : null }),
}));
// Under test is who gets the editor, not the editor.
vi.mock('../ProfileEditor', () => ({ default: () => <h1>Profile editor</h1> }));

const LINK = 'https://brew.link/p/tOgFKQHSPZ/espresso';
const stock = STOCK_PROFILES[0];
const profile = (id: string, userId: string, extra: Partial<BrewProfileRecord> = {}) =>
  ({
    id,
    userId,
    ownerName: 'Grace Hopper',
    name: 'Their Bloom',
    description: 'Long and gentle.',
    isPublic: true,
    profile: { ...stock, id, name: 'Their Bloom' },
    syncState: 'pushed',
    fellowProfileId: null,
    shareLink: null,
    lastPushedAt: null,
    machineState: null,
    machineCheckedAt: null,
    origin: 'local',
    sourceDeviceId: null,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
    ...extra,
  }) satisfies BrewProfileRecord;

// Answers by method and path; anything unlisted is a 404.
function serve(routes: Record<string, unknown>) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`;
      calls.push(key);
      if (!(key in routes)) {
        return new Response('{"error":"Profile not found"}', { status: 404 });
      }
      return new Response(JSON.stringify(routes[key]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return calls;
}

function Address() {
  return <p data-testid="address">{useLocation().pathname}</p>;
}

// Someone else's profile is read under Explore; the owner's is at /profiles/:id.
function open(id: string, at: 'mine' | 'explore' = 'explore') {
  render(
    <MemoryRouter initialEntries={[at === 'mine' ? `/profiles/${id}` : `/explore/profiles/${id}`]}>
      <Address />
      <Suspense fallback={null}>
        <Routes>
          <Route path="/profiles/:id" element={<ProfilePage at="mine" />} />
          <Route path="/explore/profiles/:id" element={<ProfilePage at="explore" />} />
        </Routes>
      </Suspense>
    </MemoryRouter>,
  );
}

const address = () => screen.getByTestId('address').textContent;

beforeEach(() => {
  session.signedIn = true;
});
afterEach(() => vi.unstubAllGlobals());

it('gives the owner the editor', async () => {
  serve({ 'GET /api/profiles/prf_mine': profile('prf_mine', 'usr_me') });
  open('prf_mine', 'mine');
  expect(await screen.findByRole('heading', { name: 'Profile editor' })).toBeTruthy();
  expect(address()).toBe('/profiles/prf_mine');
});

it('moves the owner from the Explore address to their own', async () => {
  serve({ 'GET /api/profiles/prf_mine': profile('prf_mine', 'usr_me') });
  open('prf_mine', 'explore');
  expect(await screen.findByRole('heading', { name: 'Profile editor' })).toBeTruthy();
  expect(address()).toBe('/profiles/prf_mine');
});

it("moves someone else's profile to the Explore address, where the nav marks Explore", async () => {
  serve({
    'GET /api/profiles/prf_theirs': profile('prf_theirs', 'usr_them'),
    'GET /api/fellow/status': { optedIn: false, connected: false, devices: [] },
  });
  open('prf_theirs', 'mine');
  expect(await screen.findByRole('heading', { level: 1, name: 'Their Bloom' })).toBeTruthy();
  expect(address()).toBe('/explore/profiles/prf_theirs');
});

it("shows someone else's profile read only, with its stages", async () => {
  serve({
    'GET /api/profiles/prf_theirs': profile('prf_theirs', 'usr_them'),
    'GET /api/fellow/status': { optedIn: false, connected: false, devices: [] },
  });
  open('prf_theirs');
  expect(await screen.findByRole('heading', { level: 1, name: 'Their Bloom' })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Profile editor' })).toBeNull();
  expect(screen.getByText('by Grace Hopper')).toBeTruthy();
  expect(screen.getByText('Long and gentle.')).toBeTruthy();
  const rows = within(screen.getByRole('table')).getAllByRole('row');
  // A header row, then one per stage.
  expect(rows).toHaveLength(stock.stages.length + 1);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('spinbutton')).toBeNull();
  expect(screen.getByRole('link', { name: 'Explore' })).toHaveAttribute(
    'href',
    '/explore?tab=profiles',
  );
});

it('lets a member clone it, and opens their copy', async () => {
  const calls = serve({
    'GET /api/profiles/prf_theirs': profile('prf_theirs', 'usr_them'),
    'GET /api/fellow/status': { optedIn: false, connected: false, devices: [] },
    'POST /api/profiles/prf_theirs/clone': profile('prf_copy', 'usr_me', { isPublic: false }),
    'GET /api/profiles/prf_copy': profile('prf_copy', 'usr_me', { isPublic: false }),
  });
  open('prf_theirs');
  await userEvent.click(await screen.findByRole('button', { name: 'Clone to my profiles' }));
  expect(await screen.findByRole('heading', { name: 'Profile editor' })).toBeTruthy();
  expect(calls).toContain('POST /api/profiles/prf_theirs/clone');
});

it('offers Get profile when it has a brew.link', async () => {
  serve({
    'GET /api/profiles/prf_theirs': profile('prf_theirs', 'usr_them', { shareLink: LINK }),
    'GET /api/fellow/status': { optedIn: false, connected: false, devices: [] },
  });
  open('prf_theirs');
  await userEvent.click(await screen.findByRole('button', { name: 'Get profile' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('link', { name: /Open in Fellow app/ })).toHaveAttribute(
    'href',
    LINK,
  );
});

it('says why Clone failed', async () => {
  serve({
    'GET /api/profiles/prf_theirs': profile('prf_theirs', 'usr_them'),
    'GET /api/fellow/status': { optedIn: false, connected: false, devices: [] },
  });
  open('prf_theirs');
  await userEvent.click(await screen.findByRole('button', { name: 'Clone to my profiles' }));
  expect(await screen.findByText(/Couldn’t clone it: Profile not found/)).toBeTruthy();
});

it('signed out, it is read only with a way to sign in, and asks nothing of Fellow', async () => {
  session.signedIn = false;
  const calls = serve({ 'GET /api/profiles/prf_theirs': profile('prf_theirs', 'usr_them') });
  open('prf_theirs');
  expect(await screen.findByRole('heading', { level: 1, name: 'Their Bloom' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Get profile' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Clone to my profiles' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
  expect(screen.getByText(/to send it straight to your machine/)).toBeTruthy();
  expect(calls.some((c) => c.includes('/fellow'))).toBe(false);
});

it('signed out, an address it cannot read goes to the landing page', async () => {
  session.signedIn = false;
  serve({});
  open('new', 'mine');
  await waitFor(() => expect(address()).toBe('/'));
  expect(screen.queryByText('Profile not found')).toBeNull();
});

it('says so when the profile is not there to see', async () => {
  serve({});
  open('prf_gone');
  expect(await screen.findByText('Profile not found')).toBeTruthy();
});
