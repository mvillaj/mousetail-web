import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STOCK_PROFILES, type BrewProfileRecord, type Coffee } from '@brewlab/shared';
import { LOADING_DELAY_MS } from '../../hooks/useDelayPassed';
import { ToastProvider } from '../../components/Toast';
import Explore from '../Explore';

const ME = { id: 'usr_me', displayName: 'Ada Lovelace' };
// Signed out, there is no bench, so no machine that could run a profile.
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ user: session.signedIn ? ME : null }),
}));
vi.mock('../../lib/machines', () => ({
  useMachines: () => ({
    capabilities: session.signedIn
      ? { profiling: 'pressure', cloud: null }
      : { profiling: 'none', cloud: null },
  }),
}));

const coffee = (id: string, name: string, ownerId: string, ownerName: string): Coffee => ({
  id,
  ownerId,
  ownerName,
  name,
  roaster: 'Roastery',
  origin: null,
  region: null,
  producer: null,
  varietal: null,
  process: null,
  roastLevel: null,
  altitudeMasl: null,
  roastDate: null,
  tastingNotes: [],
  url: null,
  notes: null,
  isPublic: true,
  clonedFromId: null,
  createdAt: '2026-11-01T10:00:00.000Z',
  pinnedAt: null,
  finishedAt: null,
  bagOpenedAt: null,
  freezer: [],
  spareBags: [],
  photoUrl: null,
});

const stock = STOCK_PROFILES[0];
const profile = (id: string, name: string, userId: string, ownerName: string) =>
  ({
    id,
    userId,
    ownerName,
    name,
    description: null,
    isPublic: true,
    profile: { ...stock, id, name },
    syncState: 'local',
    fellowProfileId: null,
    shareLink: null,
    lastPushedAt: null,
    machineState: null,
    machineCheckedAt: null,
    origin: 'local',
    sourceDeviceId: null,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
  }) satisfies BrewProfileRecord;

beforeEach(() => {
  session.signedIn = true;
  const coffees = [
    coffee('cof_mine', 'My Kenya', 'usr_me', 'Ada Lovelace'),
    coffee('cof_theirs', 'Their Ethiopia', 'usr_them', 'Grace Hopper'),
  ];
  const profiles = [
    profile('prf_mine', 'My Lever', 'usr_me', 'Ada Lovelace'),
    profile('prf_theirs', 'Their Bloom', 'usr_them', 'Grace Hopper'),
  ];
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (url: string) =>
        new Response(JSON.stringify(url.startsWith('/api/profiles') ? profiles : coffees), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    ),
  );
});

afterEach(() => vi.unstubAllGlobals());

function card(name: string): HTMLElement {
  const found = screen.getByRole('link', { name }).closest<HTMLElement>('article, .card');
  if (!found) throw new Error(`No card for ${name}`);
  return found;
}

function renderExplore(path = '/explore') {
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <Explore />
      </MemoryRouter>
    </ToastProvider>,
  );
}

it("offers Clone on other people's coffees but not on your own", async () => {
  renderExplore();
  await screen.findByRole('link', { name: 'Their Ethiopia' });
  expect(within(card('Their Ethiopia')).getByRole('button', { name: 'Clone' })).toBeVisible();
  expect(within(card('My Kenya')).queryByRole('button', { name: 'Clone' })).toBeNull();
});

it("opens other people's profiles under Explore, and your own in your profiles", async () => {
  renderExplore('/explore?tab=profiles');
  expect(await screen.findByRole('link', { name: 'Their Bloom' })).toHaveAttribute(
    'href',
    '/explore/profiles/prf_theirs',
  );
  expect(screen.getByRole('link', { name: 'My Lever' })).toHaveAttribute(
    'href',
    '/profiles/prf_mine',
  );
});

it("offers Clone on other people's profiles but not on your own", async () => {
  renderExplore();
  await userEvent.click(await screen.findByRole('button', { name: 'Profiles' }));
  await screen.findByRole('link', { name: 'Their Bloom' });
  expect(within(card('Their Bloom')).getByRole('button', { name: 'Clone' })).toBeVisible();
  expect(within(card('My Lever')).queryByRole('button', { name: 'Clone' })).toBeNull();
});

describe('cloning', () => {
  afterEach(() => vi.useRealTimers());

  it('shows Cloned on the coffee button, then a link to the copy in its place', async () => {
    const calls = serve({
      'GET /api/coffees/public': [
        coffee('cof_theirs', 'Their Ethiopia', 'usr_them', 'Grace Hopper'),
      ],
      'GET /api/profiles/public': [],
      'GET /api/fellow/status': { optedIn: false, connected: false, devices: [] },
      'POST /api/coffees/cof_theirs/clone': { id: 'cof_copy' },
    });
    renderExplore();
    await screen.findByRole('link', { name: 'Their Ethiopia' });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const button = within(card('Their Ethiopia')).getByRole('button', { name: 'Clone' });
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(button);

    expect(
      await within(card('Their Ethiopia')).findByRole('button', { name: 'Cloned' }),
    ).toBeTruthy();
    expect(calls.filter((c) => c.key.endsWith('/clone'))).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(2100);
    });
    const shelf = within(card('Their Ethiopia')).getByRole('link', { name: 'On your shelf' });
    expect(shelf).toHaveAttribute('href', '/coffees/cof_copy');
    expect(within(card('Their Ethiopia')).queryByRole('button', { name: /Clone/ })).toBeNull();
  });

  it('links a coffee already on your shelf to your copy instead of offering Clone', async () => {
    serve({
      'GET /api/coffees/public': [
        {
          ...coffee('cof_theirs', 'Their Ethiopia', 'usr_them', 'Grace Hopper'),
          myCloneId: 'cof_copy',
        },
        coffee('cof_other', 'Their Kenya', 'usr_them', 'Grace Hopper'),
      ],
      'GET /api/profiles/public': [],
      'GET /api/fellow/status': { optedIn: false, connected: false, devices: [] },
    });
    renderExplore();
    await screen.findByRole('link', { name: 'Their Ethiopia' });
    expect(
      within(card('Their Ethiopia')).getByRole('link', { name: 'On your shelf' }),
    ).toHaveAttribute('href', '/coffees/cof_copy');
    expect(within(card('Their Ethiopia')).queryByRole('button', { name: 'Clone' })).toBeNull();
    expect(within(card('Their Kenya')).getByRole('button', { name: 'Clone' })).toBeEnabled();
  });

  it('refreshes the list when a coffee clone is refused, since it may have been stale', async () => {
    const calls = serve(
      {
        'GET /api/coffees/public': [
          coffee('cof_theirs', 'Their Ethiopia', 'usr_them', 'Grace Hopper'),
        ],
        'GET /api/profiles/public': [],
        'GET /api/fellow/status': { optedIn: false, connected: false, devices: [] },
      },
      { 'POST /api/coffees/cof_theirs/clone': 'You have already cloned this coffee.' },
    );
    renderExplore();
    await screen.findByRole('link', { name: 'Their Ethiopia' });
    await userEvent.click(within(card('Their Ethiopia')).getByRole('button', { name: 'Clone' }));

    expect(await screen.findByText('You have already cloned this coffee.')).toBeTruthy();
    await waitFor(() =>
      expect(calls.filter((c) => c.key === 'GET /api/coffees/public').length).toBeGreaterThan(1),
    );
  });

  it('shows Cloned on the profile button and keeps it off', async () => {
    serve({
      'GET /api/coffees/public': [],
      'GET /api/profiles/public': [shared],
      'GET /api/fellow/status': { optedIn: false, connected: false, devices: [] },
      'POST /api/profiles/prf_theirs/clone': copy,
    });
    await openProfiles();
    await userEvent.click(within(card('Their Bloom')).getByRole('button', { name: 'Clone' }));
    expect(
      await within(card('Their Bloom')).findByRole('button', { name: 'Cloned' }),
    ).toBeDisabled();
  });

  it('toasts the reason when a clone fails, and leaves the button ready to retry', async () => {
    serve(
      {
        'GET /api/coffees/public': [],
        'GET /api/profiles/public': [shared],
        'GET /api/fellow/status': { optedIn: false, connected: false, devices: [] },
      },
      { 'POST /api/profiles/prf_theirs/clone': 'You have too many profiles.' },
    );
    await openProfiles();
    await userEvent.click(within(card('Their Bloom')).getByRole('button', { name: 'Clone' }));

    expect(await screen.findByText('Couldn\'t clone "Their Bloom"')).toBeTruthy();
    expect(screen.getByText('You have too many profiles.')).toBeTruthy();
    expect(within(card('Their Bloom')).getByRole('button', { name: 'Clone' })).toBeEnabled();
  });
});

it('opens on Profiles when the address says so, as coming back from a profile does', async () => {
  renderExplore('/explore?tab=profiles');
  expect(await screen.findByRole('link', { name: 'Their Bloom' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Profiles' })).toHaveAttribute('aria-pressed', 'true');
});

it('loads the first screenful of coffee photos at once and the rest lazily', async () => {
  const coffees = Array.from({ length: 5 }, (_, i) => ({
    ...coffee(`cof_${i}`, `Coffee ${i}`, 'usr_them', 'Grace Hopper'),
    photoUrl: `/api/photos/${i}`,
  }));
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (url: string) =>
        new Response(JSON.stringify(url.startsWith('/api/profiles') ? [] : coffees), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    ),
  );
  renderExplore();
  await screen.findByRole('link', { name: 'Coffee 4' });
  const loading = [...document.querySelectorAll('img.coffee-photo')].map((img) =>
    img.getAttribute('loading'),
  );
  expect(loading).toEqual(['eager', 'eager', 'eager', 'eager', 'lazy']);
});

it('asks the server to leave out your own coffees once you turn on Hide mine', async () => {
  renderExplore();
  await screen.findByRole('link', { name: 'Their Ethiopia' });
  const toggle = screen.getByRole('button', { name: 'Hide mine' });
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(vi.mocked(fetch)).toHaveBeenLastCalledWith(
    expect.stringMatching(/^\/api\/coffees\/public\?.*hideMine=1/),
    expect.anything(),
  );
});

it('blinks the Hide mine eye when toggled, not when coming back from Profiles', async () => {
  renderExplore();
  const blinking = () =>
    screen.getByRole('button', { name: 'Hide mine' }).querySelector('.eye-blink') != null;
  await userEvent.click(await screen.findByRole('button', { name: 'Hide mine' }));
  expect(blinking()).toBe(true);

  await userEvent.click(screen.getByRole('button', { name: 'Profiles' }));
  await userEvent.click(screen.getByRole('button', { name: 'Coffees' }));
  expect(screen.getByRole('button', { name: 'Hide mine' })).toHaveAttribute('aria-pressed', 'true');
  expect(blinking()).toBe(false);
});

it('does not call Explore empty while a new filter loads, after an empty one', async () => {
  let answer: ((r: Response) => void) | null = null;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url.includes('hideMine=1')
        ? new Promise<Response>((r) => (answer = r))
        : Promise.resolve(new Response('[]', { status: 200 })),
    ),
  );
  renderExplore();
  expect(await screen.findByText('Nothing published yet')).toBeTruthy();

  await userEvent.click(screen.getByRole('button', { name: 'Hide mine' }));
  expect(screen.queryByText('Nothing published yet')).toBeNull();
  expect(answer).not.toBeNull();
});

it('says why when published coffees could not be loaded', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () => new Response(JSON.stringify({ error: 'The server fell over' }), { status: 500 }),
    ),
  );
  renderExplore();
  expect(
    await screen.findByText(/Couldn't load published coffees: The server fell over/),
  ).toBeTruthy();
  expect(screen.queryByText('Nothing published yet')).toBeNull();
});

const LINK = 'https://brew.link/p/tOgFKQHSPZ/espresso';
const ES1 = {
  id: 'FS_1',
  displayName: 'Kitchen ES1',
  model: 'ES1',
  supportsEspressoProfiles: true,
};

// Answers by method and path; anything unlisted is a 404 so a stray call shows up.
function serve(routes: Record<string, unknown>, failing: Record<string, string> = {}) {
  const calls: { key: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`;
      calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (key in failing) {
        return new Response(JSON.stringify({ error: failing[key] }), { status: 502 });
      }
      if (!(key in routes)) return new Response('{"error":"Not found"}', { status: 404 });
      return new Response(JSON.stringify(routes[key]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return calls;
}

const shared = {
  ...profile('prf_theirs', 'Their Bloom', 'usr_them', 'Grace Hopper'),
  shareLink: LINK,
};
const copy = { ...profile('prf_copy', 'Their Bloom', 'usr_me', 'Ada Lovelace'), isPublic: false };

async function openProfiles() {
  renderExplore();
  await userEvent.click(await screen.findByRole('button', { name: 'Profiles' }));
  await screen.findByRole('link', { name: 'Their Bloom' });
}

it('offers no Send to Fellow without a link or a Fellow connection', async () => {
  serve({
    'GET /api/coffees/public': [],
    'GET /api/profiles/public': [profile('prf_theirs', 'Their Bloom', 'usr_them', 'Grace Hopper')],
    'GET /api/fellow/status': { optedIn: false, connected: false, devices: [] },
  });
  await openProfiles();
  expect(within(card('Their Bloom')).queryByRole('button', { name: 'Send to Fellow' })).toBeNull();
});

it('without the integration, Send to Fellow shows the brew.link and saves a copy only when asked', async () => {
  const calls = serve({
    'GET /api/coffees/public': [],
    'GET /api/profiles/public': [shared],
    'GET /api/fellow/status': { optedIn: false, connected: false, devices: [] },
    'POST /api/profiles/prf_theirs/clone': copy,
  });
  await openProfiles();
  await userEvent.click(
    within(card('Their Bloom')).getByRole('button', { name: 'Send to Fellow' }),
  );

  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('link', { name: /Open in Fellow app/ })).toHaveAttribute(
    'href',
    LINK,
  );
  expect(within(dialog).getByTitle(/QR code for Their Bloom/)).toBeTruthy();
  expect(calls.some((c) => c.key.endsWith('/clone'))).toBe(false);

  await userEvent.click(within(dialog).getByRole('button', { name: /save a copy/i }));
  expect(await within(dialog).findByRole('link', { name: 'Open your copy' })).toHaveAttribute(
    'href',
    '/profiles/prf_copy',
  );
});

it('with the integration, Send to Fellow copies the profile and sends the copy to the machine', async () => {
  const calls = serve({
    'GET /api/coffees/public': [],
    'GET /api/profiles/public': [shared],
    'GET /api/fellow/status': { optedIn: true, connected: true, devices: [ES1] },
    'POST /api/profiles/prf_theirs/clone': copy,
    'POST /api/fellow/push/prf_copy': { ok: true, message: 'Pushed "Their Bloom" to Fellow.' },
  });
  await openProfiles();
  await userEvent.click(
    within(card('Their Bloom')).getByRole('button', { name: 'Send to Fellow' }),
  );

  const dialog = await screen.findByRole('dialog', { name: 'Send to Fellow?' });
  // The same three steps as Send to Fellow on the profile page.
  expect(within(dialog).getByRole('list', { name: 'Sending to Fellow' })).toBeTruthy();
  expect(within(dialog).getByText(/custom folder on Kitchen ES1/)).toBeTruthy();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Send' }));

  await screen.findByRole('dialog', { name: 'Sent' });
  expect(within(dialog).getByRole('status')).toHaveTextContent(
    'Sent. Pushed "Their Bloom" to Fellow. A copy is in your profiles.',
  );
  expect(calls.find((c) => c.key === 'POST /api/fellow/push/prf_copy')?.body).toEqual({
    deviceId: 'FS_1',
  });
});

it('offers to make the sent copy active on the machine it went to', async () => {
  const calls = serve({
    'GET /api/coffees/public': [],
    'GET /api/profiles/public': [shared],
    'GET /api/fellow/status': { optedIn: true, connected: true, devices: [ES1] },
    'POST /api/profiles/prf_theirs/clone': copy,
    'POST /api/fellow/push/prf_copy': {
      ok: true,
      message: 'Pushed "Their Bloom" to Fellow.',
      deviceId: 'FS_1',
      fellowProfileId: 'fp_9',
      active: false,
    },
    'PUT /api/fellow/devices/FS_1/active-profile': { activeProfileId: 'fp_9' },
  });
  await openProfiles();
  await userEvent.click(
    within(card('Their Bloom')).getByRole('button', { name: 'Send to Fellow' }),
  );
  const dialog = await screen.findByRole('dialog', { name: 'Send to Fellow?' });
  await userEvent.click(within(dialog).getByRole('button', { name: 'Send' }));

  await userEvent.click(await within(dialog).findByRole('button', { name: 'Activate' }));
  expect(await within(dialog).findByRole('button', { name: 'Active' })).toBeTruthy();
  expect(calls.find((c) => c.key.startsWith('PUT'))?.body).toEqual({ profileId: 'fp_9' });
});

it('keeps the copy and says so when Fellow refuses it', async () => {
  serve(
    {
      'GET /api/coffees/public': [],
      'GET /api/profiles/public': [shared],
      'GET /api/fellow/status': { optedIn: true, connected: true, devices: [ES1] },
      'POST /api/profiles/prf_theirs/clone': copy,
    },
    {
      'POST /api/fellow/push/prf_copy':
        'Your Kitchen ES1 already has a profile named “Their Bloom”.',
    },
  );
  await openProfiles();
  await userEvent.click(
    within(card('Their Bloom')).getByRole('button', { name: 'Send to Fellow' }),
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Send' }));

  const dialog = await screen.findByRole('dialog', { name: 'Saved, not sent' });
  expect(within(dialog).getByRole('status')).toHaveTextContent(
    /in your profiles, but Fellow didn’t take it: .*already has a profile named/,
  );
  expect(within(dialog).getByRole('link', { name: 'Open your copy' })).toHaveAttribute(
    'href',
    '/profiles/prf_copy',
  );
});

it('sends the same copy again when the first send was refused', async () => {
  const failing = { 'POST /api/fellow/push/prf_copy': 'Fellow is down.' };
  const calls = serve(
    {
      'GET /api/coffees/public': [],
      'GET /api/profiles/public': [shared],
      'GET /api/fellow/status': { optedIn: true, connected: true, devices: [ES1] },
      'POST /api/profiles/prf_theirs/clone': copy,
      'POST /api/fellow/push/prf_copy': { ok: true, message: 'Pushed "Their Bloom" to Fellow.' },
    },
    failing,
  );
  await openProfiles();
  await userEvent.click(
    within(card('Their Bloom')).getByRole('button', { name: 'Send to Fellow' }),
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Send' }));
  await screen.findByRole('dialog', { name: 'Saved, not sent' });
  await userEvent.click(screen.getByRole('button', { name: 'Done' }));

  delete (failing as Record<string, string>)['POST /api/fellow/push/prf_copy'];
  await userEvent.click(
    within(card('Their Bloom')).getByRole('button', { name: 'Send to Fellow' }),
  );
  const dialog = await screen.findByRole('dialog', { name: 'Send to Fellow?' });
  expect(within(dialog).getByText(/Sends your copy of “Their Bloom”/)).toBeTruthy();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Send' }));

  await screen.findByRole('dialog', { name: 'Sent' });
  expect(calls.filter((c) => c.key === 'POST /api/profiles/prf_theirs/clone')).toHaveLength(1);
  expect(calls.filter((c) => c.key === 'POST /api/fellow/push/prf_copy')).toHaveLength(2);
});

it('says why a copy could not be saved', async () => {
  serve(
    {
      'GET /api/coffees/public': [],
      'GET /api/profiles/public': [shared],
      'GET /api/fellow/status': { optedIn: false, connected: false, devices: [] },
    },
    { 'POST /api/profiles/prf_theirs/clone': 'You have too many profiles.' },
  );
  await openProfiles();
  await userEvent.click(
    within(card('Their Bloom')).getByRole('button', { name: 'Send to Fellow' }),
  );
  const dialog = await screen.findByRole('dialog');
  await userEvent.click(within(dialog).getByRole('button', { name: /save a copy/i }));

  expect(
    await within(dialog).findByText(/Couldn’t save a copy: You have too many profiles\./),
  ).toBeTruthy();
  expect(within(dialog).getByRole('button', { name: 'Try again' })).toBeTruthy();
});

describe('signed out', () => {
  beforeEach(() => {
    session.signedIn = false;
  });

  it('shows coffees with no Clone and no link to their page', async () => {
    renderExplore();
    const title = await screen.findByText('Their Ethiopia');
    expect(title.closest('a')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clone' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hide mine' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
    expect(screen.getByText(/to clone coffees onto your shelf/)).toBeTruthy();
  });

  it('shows shared profiles without a machine, each opening its read-only page', async () => {
    serve({ 'GET /api/coffees/public': [], 'GET /api/profiles/public': [shared] });
    renderExplore();
    await userEvent.click(await screen.findByRole('button', { name: 'Profiles' }));

    expect(await screen.findByRole('link', { name: 'Their Bloom' })).toHaveAttribute(
      'href',
      '/explore/profiles/prf_theirs',
    );
    expect(screen.queryByRole('button', { name: 'Send to Fellow' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clone' })).toBeNull();
    expect(screen.getByText(/to send profiles straight to your machine/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'sign up' })).toHaveAttribute('href', '/sign-up');
  });

  it('does not ask for the Fellow connection', async () => {
    const calls = serve({ 'GET /api/coffees/public': [], 'GET /api/profiles/public': [] });
    renderExplore();
    await userEvent.click(await screen.findByRole('button', { name: 'Profiles' }));
    await screen.findByText('No shared profiles yet');
    expect(calls.some((c) => c.key.startsWith('GET /api/fellow'))).toBe(false);
  });
});

describe('while loading', () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    ['/explore', '.shelf-grid .coffee-card'],
    ['/explore?tab=profiles', '.profile-recipes > .profile-recipe'],
  ])('holds the shape of the content at %s', (path, shape) => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})),
    );
    renderExplore(path);
    expect(document.querySelector(shape)).toBeNull();
    act(() => {
      vi.advanceTimersByTime(LOADING_DELAY_MS);
    });
    expect(screen.getByText(/Loading (coffees|profiles)/)).toBeTruthy();
    expect(document.querySelector(shape)).toBeTruthy();
  });
});

describe('on a phone', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width: 600px'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  });

  const lastCoffeesUrl = () =>
    vi
      .mocked(fetch)
      .mock.calls.map((c) => String(c[0]))
      .filter((u) => u.startsWith('/api/coffees/public'))
      .at(-1);

  it('keeps search beside a Filters button and shows no filter row until one is on', async () => {
    renderExplore();
    await screen.findByRole('link', { name: 'Their Ethiopia' });
    expect(screen.getByRole('searchbox', { name: 'Search coffees' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filters' })).toBeTruthy();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Remove filter/ })).toBeNull();
  });

  it('chooses a roast from a radio list and hides your coffees with a checkbox, at once', async () => {
    renderExplore();
    await screen.findByRole('link', { name: 'Their Ethiopia' });
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const roasts = await screen.findByRole('radiogroup', { name: 'Roast level' });
    expect(within(roasts).getByRole('radio', { name: 'Any roast' })).toBeChecked();
    await userEvent.click(within(roasts).getByRole('radio', { name: 'Light' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Hide my coffees' }));
    expect(lastCoffeesUrl()).toMatch(/roast=light.*hideMine=1/);

    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: /Filters/ })).toHaveTextContent('2');
    expect(screen.getByText('Light roast · Hiding mine')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Filters/ })).toHaveAttribute('data-active');
  });

  it('moves between roasts with the arrow keys', async () => {
    renderExplore();
    await screen.findByRole('link', { name: 'Their Ethiopia' });
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const any = await screen.findByRole('radio', { name: 'Any roast' });
    any.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: 'Light' })).toBeChecked();
    expect(lastCoffeesUrl()).toMatch(/roast=light/);
  });

  it('changes a filter in the popover, and Clear all or Reset filters clears them all', async () => {
    renderExplore();
    await screen.findByRole('link', { name: 'Their Ethiopia' });
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(screen.queryByRole('button', { name: 'Reset filters' })).toBeNull();
    await userEvent.click(await screen.findByRole('radio', { name: 'Light' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Hide my coffees' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Medium-light' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.getByText('Medium-light roast · Hiding mine')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(lastCoffeesUrl()).not.toMatch(/roast=|hideMine/);
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Hide my coffees' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Reset filters' }));
    expect(lastCoffeesUrl()).not.toMatch(/hideMine/);
  });

  it('offers no Hide my coffees when signed out, and no toolbar on the Profiles tab', async () => {
    session.signedIn = false;
    renderExplore();
    await screen.findByText('Their Ethiopia');
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
    await screen.findByRole('radiogroup');
    expect(screen.queryByRole('checkbox')).toBeNull();

    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Profiles' }));
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull();
  });
});

describe('an empty list', () => {
  const serveCoffees = (listed: Coffee[]) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const filtered = /[?&](q|roast|hideMine)=/.test(url);
        const body = url.startsWith('/api/coffees/public') ? (filtered ? [] : listed) : [];
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );

  it('says nothing is published only when the library is empty', async () => {
    serveCoffees([]);
    renderExplore();
    expect(await screen.findByText('Nothing published yet')).toBeTruthy();
    expect(screen.queryByText('No matching coffees')).toBeNull();
  });

  it('says nothing matches when a search or filter finds none, and clears them', async () => {
    serveCoffees([coffee('cof_theirs', 'Their Ethiopia', 'usr_them', 'Grace Hopper')]);
    renderExplore();
    await screen.findByRole('link', { name: 'Their Ethiopia' });
    await userEvent.type(screen.getByPlaceholderText(/Search roaster/), 'zzz');

    expect(await screen.findByText('No matching coffees')).toBeTruthy();
    expect(screen.getByText(/Nothing fits that search\./)).toBeTruthy();
    expect(screen.queryByText('Nothing published yet')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(await screen.findByRole('link', { name: 'Their Ethiopia' })).toBeTruthy();
    expect(screen.getByPlaceholderText(/Search roaster/)).toHaveValue('');
  });
});
