import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FELLOW_SESSION_EXPIRED,
  STOCK_PROFILES,
  formatRatio,
  roundF,
  totalDurationS,
  yieldG,
  type AiStatus,
  type BrewProfileRecord,
  type Coffee,
  type FellowConnectionStatus,
} from '@brewlab/shared';
import { ToastProvider } from '../../components/Toast';
import Profiles from '../Profiles';

let ai: AiStatus;
vi.mock('../../lib/ai', () => ({ useAi: () => ai }));
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ user: { tempUnit: 'F' } }) }));

const coffee = (over: Partial<Coffee>): Coffee => ({
  id: 'cof_1',
  ownerId: 'usr_1',
  ownerName: 'Ada Lovelace',
  name: 'Kenya Kiambu',
  roaster: 'Sey',
  origin: 'Kenya',
  region: null,
  producer: null,
  varietal: null,
  process: 'washed',
  roastLevel: 'light',
  altitudeMasl: null,
  roastDate: null,
  tastingNotes: [],
  url: null,
  notes: null,
  isPublic: false,
  clonedFromId: null,
  createdAt: '2026-10-01T00:00:00.000Z',
  pinnedAt: null,
  finishedAt: null,
  bagOpenedAt: null,
  freezer: [],
  spareBags: [],
  photoUrl: null,
  ...over,
});

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => handler(url, init));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

// Stands in for the editor: shows which draft it was handed.
function EditorStub() {
  const state = useLocation().state as { coffeeName: string; rationale: string } | null;
  return (
    <p>
      editor for {state?.coffeeName}: {state?.rationale}
    </p>
  );
}

function OpenedStub() {
  return (
    <>
      <p>opened profile</p>
      <p>{useParams().id}</p>
    </>
  );
}

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/profiles']}>
      <Routes>
        <Route path="/profiles" element={<Profiles />} />
        <Route path="/profiles/new" element={<EditorStub />} />
        <Route path="/profiles/:id" element={<OpenedStub />} />
      </Routes>
    </MemoryRouter>,
    { wrapper: ToastProvider },
  );

const openPicker = () => fireEvent.click(screen.getByRole('button', { name: 'New profile' }));

beforeEach(() => {
  ai = { enabled: true };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const chooseCoffeeView = async () => {
  openPicker();
  fireEvent.click(await screen.findByRole('button', { name: 'Choose a coffee' }));
};
const generate = () => fireEvent.click(screen.getByRole('button', { name: 'Generate profile' }));

describe('Profiles picker menu', () => {
  it('offers the three starts, with scratch going straight to the blank editor', async () => {
    stubFetch(() => json(200, []));
    renderPage();
    openPicker();

    const dialog = screen.getByRole('dialog', { name: 'New brew profile' });
    expect(
      within(dialog).getByRole('button', { name: /Use a Fellow profile/ }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('AI-assisted')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Start from scratch/ }));

    expect(await screen.findByText(/editor for/)).toBeInTheDocument();
  });

  it('opens with focus on the dialog, not on one of its starts', () => {
    stubFetch(() => json(200, []));
    // StrictMode runs effects twice, which once sent focus to the coffee start.
    render(
      <StrictMode>
        <MemoryRouter>
          <ToastProvider>
            <Profiles />
          </ToastProvider>
        </MemoryRouter>
      </StrictMode>,
    );
    openPicker();
    expect(screen.getByRole('dialog', { name: 'New brew profile' })).toHaveFocus();
  });

  it('explains instead of offering coffees when AI is off', () => {
    ai = { enabled: false, reason: 'Set ANTHROPIC_API_KEY on the server.' };
    stubFetch(() => json(200, []));
    renderPage();
    openPicker();

    expect(screen.getByText('Set ANTHROPIC_API_KEY on the server.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose a coffee' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Start from scratch/ })).toBeEnabled();
  });
});

describe('Profiles picker, designing for a coffee', () => {
  const library = (url: string) => {
    if (url === '/api/profiles') return json(200, []);
    if (url === '/api/coffees')
      return json(200, [
        coffee({}),
        coffee({
          id: 'cof_2',
          name: 'Ethiopia Guji',
          roaster: 'Tim Wendelboe',
          origin: 'Ethiopia',
        }),
      ]);
    return json(404);
  };

  it('designs a profile only once a coffee is chosen and Generate is pressed', async () => {
    const fetch = stubFetch((url) => {
      if (url === '/api/ai/suggest-profile/cof_1')
        return json(200, {
          profile: { id: 'draft', name: 'Kiambu', stages: [] },
          rationale: 'Dense and bright, so hotter and longer.',
          coffeeName: 'Kenya Kiambu',
        });
      return library(url);
    });
    renderPage();
    await chooseCoffeeView();

    const kiambu = await screen.findByRole('radio', { name: /Kenya Kiambu/ });
    expect(screen.getByRole('button', { name: 'Generate profile' })).toBeDisabled();
    fireEvent.click(kiambu);
    // Choosing is not asking.
    expect(fetch.mock.calls.some(([url]) => String(url).startsWith('/api/ai/'))).toBe(false);
    generate();

    expect(
      await screen.findByText('editor for Kenya Kiambu: Dense and bright, so hotter and longer.'),
    ).toBeInTheDocument();
    const call = fetch.mock.calls.find(([url]) => url === '/api/ai/suggest-profile/cof_1');
    expect(call?.[1]?.method).toBe('POST');
    // A draft, not a record: nothing was created on the way.
    expect(fetch.mock.calls.some(([url, init]) => url === '/api/profiles' && init?.method)).toBe(
      false,
    );
  });

  it('keeps the chosen coffee when going back and returning', async () => {
    stubFetch(library);
    renderPage();
    await chooseCoffeeView();
    fireEvent.click(await screen.findByRole('radio', { name: /Ethiopia Guji/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('button', { name: /Start from scratch/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose a coffee' }));

    expect(await screen.findByRole('radio', { name: /Ethiopia Guji/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Generate profile' })).toBeEnabled();
  });

  it('holds the search and Generate in place, disabled, until the coffees load', async () => {
    let arrive = () => {};
    const arrived = new Promise<void>((resolve) => (arrive = resolve));
    stubFetch(async (url) => {
      if (url === '/api/coffees') await arrived;
      return library(url);
    });
    renderPage();
    await chooseCoffeeView();

    expect(screen.getByText('Loading your coffees')).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Generate profile' })).toBeDisabled();
    expect(screen.getByRole('searchbox', { name: 'Search coffees' })).toBeDisabled();
    arrive();

    expect(await screen.findByRole('radio', { name: /Ethiopia Guji/ })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search coffees' })).toBeEnabled();
    expect(screen.queryByText('Loading your coffees')).not.toBeInTheDocument();
  });

  it('says why when the coffees fail to load', async () => {
    stubFetch((url) =>
      url === '/api/coffees' ? json(500, { error: 'Coffees down' }) : library(url),
    );
    renderPage();
    await chooseCoffeeView();

    expect(await screen.findByText(/Couldn't load your coffees: Coffees down/)).toBeInTheDocument();
    expect(screen.queryByText('Loading your coffees')).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  it('filters the list by what is typed', async () => {
    stubFetch(library);
    renderPage();
    await chooseCoffeeView();
    await screen.findByRole('radio', { name: /Kenya Kiambu/ });

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search coffees' }), {
      target: { value: 'wendelboe' },
    });

    expect(screen.queryByRole('radio', { name: /Kenya Kiambu/ })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Ethiopia Guji/ })).toBeInTheDocument();
  });

  it('will not generate for a chosen coffee the search has hidden', async () => {
    stubFetch(library);
    renderPage();
    await chooseCoffeeView();
    fireEvent.click(await screen.findByRole('radio', { name: /Kenya Kiambu/ }));
    const search = screen.getByRole('searchbox', { name: 'Search coffees' });

    fireEvent.change(search, { target: { value: 'wendelboe' } });
    expect(screen.getByRole('button', { name: 'Generate profile' })).toBeDisabled();

    fireEvent.change(search, { target: { value: '' } });
    expect(screen.getByRole('radio', { name: /Kenya Kiambu/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Generate profile' })).toBeEnabled();
  });

  it('moves the choice with the arrow keys', async () => {
    stubFetch(library);
    renderPage();
    await chooseCoffeeView();
    const first = await screen.findByRole('radio', { name: /Kenya Kiambu/ });

    fireEvent.keyDown(first, { key: 'ArrowDown' });

    expect(screen.getByRole('radio', { name: /Ethiopia Guji/ })).toBeChecked();
  });

  it('holds the list and navigation while one is designing', async () => {
    let answer: (r: Response) => void = () => {};
    const fetch = stubFetch((url) => {
      // Left hanging so the in-flight state can be looked at.
      if (url.startsWith('/api/ai/')) return new Promise<Response>((r) => (answer = r));
      return library(url);
    });
    renderPage();
    await chooseCoffeeView();
    fireEvent.click(await screen.findByRole('radio', { name: /Kenya Kiambu/ }));
    generate();

    const busy = await screen.findByRole('button', { name: 'Designing…' });
    expect(busy).toHaveAttribute('aria-busy', 'true');
    // A second press while designing is ignored.
    fireEvent.click(busy);
    expect(fetch.mock.calls.filter(([url]) => url.startsWith('/api/ai/'))).toHaveLength(1);
    expect(screen.getByRole('radio', { name: /Ethiopia Guji/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    // Nor can the dialog be closed, which would drop the draft.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Designing…' })).toBeInTheDocument();
    answer(json(503, { error: 'nope' }));
  });

  it('shows why a suggestion failed and keeps the choice', async () => {
    stubFetch((url) =>
      url === '/api/ai/suggest-profile/cof_1'
        ? json(429, { error: 'You have used this month’s AI budget.' })
        : library(url),
    );
    renderPage();
    await chooseCoffeeView();
    fireEvent.click(await screen.findByRole('radio', { name: /Kenya Kiambu/ }));
    generate();

    expect(await screen.findByText('You have used this month’s AI budget.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Kenya Kiambu/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Generate profile' })).toBeEnabled();
  });

  it('points to the coffees page when there are none yet', async () => {
    stubFetch(() => json(200, []));
    renderPage();
    await chooseCoffeeView();

    expect(await screen.findByRole('link', { name: 'Add a coffee' })).toHaveAttribute(
      'href',
      '/coffees',
    );
  });
});

describe('Profiles picker, starting from a factory profile', () => {
  const stock = STOCK_PROFILES.find((p) => p.name === 'Lever')!;
  const lever = {
    id: 'prf_lever',
    userId: 'usr_1',
    name: 'Lever',
    description: null,
    isPublic: false,
    profile: { ...stock, id: 'prf_lever' },
    syncState: 'local',
    fellowProfileId: null,
    shareLink: null,
    lastPushedAt: null,
    machineState: null,
    machineCheckedAt: null,
    origin: 'local',
    sourceDeviceId: null,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  } satisfies BrewProfileRecord;

  it.each([
    ['a new shelf', [], 'Custom lever'],
    ['a shelf with the default itself', [lever], 'Custom lever'],
    ['a shelf that has one', [{ ...lever, name: 'Custom Lever' }], 'Custom lever copy'],
  ])('is saved under its own name, never the default’s, on %s', async (_, shelf, name) => {
    const posted: { name: string; profile: { name: string } }[] = [];
    stubFetch((url, init) => {
      if (url === '/api/profiles' && init?.method === 'POST') {
        posted.push(JSON.parse(String(init.body)));
        return json(201, { id: 'prf_new' });
      }
      if (url === '/api/profiles') return json(200, shelf);
      return json(200, []);
    });
    renderPage();
    await screen.findByText(shelf[0]?.name ?? 'No profiles yet');
    openPicker();
    fireEvent.click(screen.getByRole('button', { name: /Use a Fellow profile/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Lever/ }));

    expect(await screen.findByText('opened profile')).toBeInTheDocument();
    expect(posted[0]).toMatchObject({ name, profile: { name } });
  });

  it('says why when the profile could not be created', async () => {
    stubFetch((url, init) => {
      if (url === '/api/profiles' && init?.method === 'POST')
        return json(409, { error: 'You already have a profile named “Lever”.' });
      if (url === '/api/profiles') return json(200, []);
      return json(200, []);
    });
    renderPage();
    openPicker();
    fireEvent.click(screen.getByRole('button', { name: /Use a Fellow profile/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Lever/ }));

    expect(
      await screen.findByText('You already have a profile named “Lever”.'),
    ).toBeInTheDocument();
  });
});

describe('Profiles loading', () => {
  it('does not call the list empty before the profiles arrive', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
    renderPage();
    expect(screen.queryByText('No profiles yet')).toBeNull();
  });

  it('says why when the profiles could not be loaded', async () => {
    stubFetch(() => json(500, { error: 'The server fell over' }));
    renderPage();
    expect(
      await screen.findByText(/Couldn't load your profiles: The server fell over/),
    ).toBeTruthy();
    expect(screen.queryByText('No profiles yet')).toBeNull();
  });
});

describe('Profiles list', () => {
  const lever = STOCK_PROFILES.find((p) => p.name === 'Lever')!;
  const classic = STOCK_PROFILES.find((p) => p.name === 'Classic 9 bar')!;
  const record = (over: Partial<BrewProfileRecord>): BrewProfileRecord => ({
    id: 'prf_lever',
    userId: 'usr_1',
    name: 'Lever',
    description: null,
    isPublic: false,
    profile: { ...lever, id: 'prf_lever' },
    syncState: 'local',
    fellowProfileId: null,
    shareLink: null,
    lastPushedAt: null,
    machineState: null,
    machineCheckedAt: null,
    origin: 'local',
    sourceDeviceId: null,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...over,
  });

  it('does not call a profile sent from here "Imported from Fellow"', async () => {
    stubFetch((url) =>
      url === '/api/profiles'
        ? json(200, [record({ origin: 'custom', syncState: 'pushed', fellowProfileId: 'f_1' })])
        : json(404),
    );
    renderPage();

    const sheet = (await screen.findByRole('heading', { name: 'Lever' })).closest('article')!;
    expect(within(sheet).getByText('Custom profile')).toBeInTheDocument();
    expect(screen.queryByText('Imported from Fellow')).toBeNull();
  });

  it('labels where each profile came from, its readings, and whether it is on the machine or shared', async () => {
    stubFetch((url) =>
      url === '/api/profiles'
        ? json(200, [
            record({ origin: 'factory', syncState: 'pushed', isPublic: true }),
            record({
              id: 'prf_classic',
              name: 'Classic 9 bar',
              origin: 'drop',
              syncState: 'stale',
              description: 'One flat stage at nine bar.',
              profile: { ...classic, id: 'prf_classic' },
            }),
          ])
        : json(404),
    );
    renderPage();

    const leverSheet = (await screen.findByRole('heading', { name: 'Lever' })).closest('article')!;
    const classicSheet = screen.getByRole('heading', { name: 'Classic 9 bar' }).closest('article')!;

    expect(within(leverSheet).getByText('Fellow original')).toBeInTheDocument();
    expect(within(leverSheet).getByText('On machine')).toBeInTheDocument();
    expect(within(leverSheet).getByText('Shared')).toBeInTheDocument();
    expect(within(leverSheet).getByRole('link', { name: 'Lever' })).toHaveAttribute(
      'href',
      '/profiles/prf_lever',
    );

    expect(within(classicSheet).getByText('Fellow Drop')).toBeInTheDocument();
    expect(within(classicSheet).getByText('Edited since sending')).toBeInTheDocument();
    expect(within(classicSheet).queryByText('Shared')).toBeNull();
    expect(within(classicSheet).getByText('One flat stage at nine bar.')).toBeInTheDocument();

    const reading = (label: string) =>
      within(classicSheet).getByText(label).nextElementSibling?.textContent;
    expect(reading('Temperature')).toBe(`${roundF(classic.brewTempC)}°F`);
    expect(reading('Dose → yield')).toBe(`${classic.doseG}→${yieldG(classic)}g`);
    expect(reading('Duration')).toBe(`${totalDurationS(classic)}s`);
    expect(reading('Ratio')).toBe(formatRatio(classic.ratio));
  });

  it.each([
    ['No longer on machine', { syncState: 'pushed', machineState: 'gone' }],
    ['No longer on machine', { syncState: 'stale', machineState: 'gone' }],
    ['Changed in Fellow', { syncState: 'pushed', machineState: 'changed' }],
    ['Changed in both places', { syncState: 'stale', machineState: 'changed' }],
    ['Edited since sending', { syncState: 'stale', machineState: 'in_sync' }],
  ] satisfies [string, Partial<BrewProfileRecord>][])('says "%s" for %o', async (label, over) => {
    const machineCheckedAt = new Date().toISOString();
    stubFetch((url) =>
      url === '/api/profiles' ? json(200, [record({ ...over, machineCheckedAt })]) : json(404),
    );
    renderPage();
    expect(await screen.findByText(label)).toBeInTheDocument();
    expect(screen.queryByText(/last checked/)).toBeNull();
  });

  it('says when a profile was last seen on the machine', async () => {
    const yesterday = new Date(Date.now() - 30 * 3600_000).toISOString();
    stubFetch((url) =>
      url === '/api/profiles'
        ? json(200, [
            record({ syncState: 'pushed', machineState: 'in_sync', machineCheckedAt: yesterday }),
          ])
        : json(404),
    );
    renderPage();
    expect(await screen.findByText('On machine')).toHaveTextContent(
      'On machine · last checked Yesterday',
    );
  });

  it('draws every curve on one time axis, as long as the longest profile', async () => {
    const short = {
      ...classic,
      id: 'prf_short',
      stages: [{ ...classic.stages[0]!, durationS: 20 }],
    };
    const long = { ...classic, id: 'prf_long', stages: [{ ...classic.stages[0]!, durationS: 47 }] };
    stubFetch((url) =>
      url === '/api/profiles'
        ? json(200, [
            record({ id: 'prf_short', name: 'Short', profile: short }),
            record({ id: 'prf_long', name: 'Long', profile: long }),
          ])
        : json(404),
    );
    const { container } = renderPage();
    await screen.findByRole('heading', { name: 'Short' });

    const lastTicks = [...container.querySelectorAll('.profile-recipe-ticks')].map(
      (ticks) => ticks.lastElementChild?.textContent,
    );
    expect(lastTicks).toEqual(['50s', '50s']);
  });

  const choose = async (item: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'More for Lever' }));
    fireEvent.click(screen.getByRole('menuitem', { name: item }));
  };

  // Chooses Duplicate and leaves the request open; `finish` answers it and puts the copy on the list.
  async function startDuplicate() {
    const copy = record({ id: 'prf_copy', name: 'Lever copy' });
    const list = [record({})];
    let answer: (r: Response) => void = () => {};
    const fetch = stubFetch((url) => {
      if (url === '/api/profiles/prf_lever/clone') return new Promise((r) => (answer = r));
      return url === '/api/profiles' ? json(200, list) : json(404);
    });
    const requests = () => fetch.mock.calls.filter(([url]) => url.endsWith('/clone'));
    renderPage();
    await choose('Duplicate');
    await waitFor(() => expect(requests()).toHaveLength(1));
    const finish = () => {
      list.push(copy);
      answer(json(201, copy));
    };
    return { requests, finish };
  }

  it('duplicates a profile once from its menu, then opens the copy', async () => {
    const { requests, finish } = await startDuplicate();
    // Asking again while the first is on its way makes no second copy.
    await choose('Duplicating…');
    finish();

    expect(await screen.findByText('prf_copy')).toBeInTheDocument();
    expect(requests()).toHaveLength(1);
    expect(requests()[0]?.[1]?.method).toBe('POST');
  });

  it('stays where the person went when the copy arrives after they left', async () => {
    const { finish } = await startDuplicate();
    fireEvent.click(screen.getByRole('link', { name: 'Lever' }));
    expect(screen.getByText('prf_lever')).toBeInTheDocument();

    await act(async () => {
      finish();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByText('prf_lever')).toBeInTheDocument();
    expect(screen.queryByText('prf_copy')).toBeNull();
  });

  it('keeps an open New profile dialog when the copy arrives, and lists the copy', async () => {
    const { finish } = await startDuplicate();
    openPicker();
    finish();

    expect(await screen.findByText('Lever copy')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'New brew profile' })).toBeInTheDocument();
  });

  it('drops a profile deleted elsewhere from the list when duplicating it is refused', async () => {
    let gone = false;
    stubFetch((url) => {
      if (url === '/api/profiles/prf_lever/clone') {
        gone = true;
        return json(404, { error: 'Profile not found' });
      }
      return url === '/api/profiles' ? json(200, gone ? [] : [record({})]) : json(404);
    });
    renderPage();
    await choose('Duplicate');

    expect(await screen.findByText('No profiles yet')).toBeInTheDocument();
  });

  it('says why a profile could not be duplicated, and lets it be tried again', async () => {
    let tries = 0;
    stubFetch((url) => {
      if (url === '/api/profiles/prf_lever/clone')
        return ++tries === 1
          ? json(500, { error: 'The server fell over' })
          : json(201, record({ id: 'prf_copy' }));
      return url === '/api/profiles' ? json(200, [record({})]) : json(404);
    });
    renderPage();
    await choose('Duplicate');

    const toasts = screen.getByRole('region', { name: 'Notifications' });
    expect(await within(toasts).findByText('Couldn’t duplicate “Lever”')).toBeInTheDocument();
    expect(within(toasts).getByText('The server fell over')).toBeInTheDocument();

    await choose('Duplicate');
    expect(await screen.findByText('prf_copy')).toBeInTheDocument();
  });

  const connected: FellowConnectionStatus = {
    optedIn: true,
    connected: true,
    email: 'me@example.com',
    devices: [
      {
        id: 'FS_1',
        displayName: 'Kitchen ES1',
        model: 'Espresso Series 1',
        family: 'espresso',
        supportsEspressoProfiles: true,
      },
    ],
  };
  const sent: Partial<BrewProfileRecord> = {
    origin: 'custom',
    syncState: 'pushed',
    fellowProfileId: 'fp_1',
    sourceDeviceId: 'FS_1',
  };

  // Lists one profile until a DELETE succeeds, and opens its delete dialog.
  async function openDelete(
    over: Partial<BrewProfileRecord>,
    status: FellowConnectionStatus = connected,
    answer: () => Response | Promise<Response> = () => json(204),
  ) {
    let deleted = false;
    const fetch = stubFetch(async (url, init) => {
      if (init?.method === 'DELETE') {
        const res = await answer();
        deleted = res.ok;
        return res;
      }
      if (url === '/api/fellow/status') return json(200, status);
      return url === '/api/profiles' ? json(200, deleted ? [] : [record(over)]) : json(404);
    });
    const deletes = () =>
      fetch.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([url]) => url);
    renderPage();
    await waitFor(() =>
      expect(fetch.mock.calls.some(([url]) => url === '/api/fellow/status')).toBe(true),
    );
    await choose('Delete');
    const dialog = within(await screen.findByRole('dialog', { name: 'Delete profile?' }));
    expect(dialog.getByText('Lever')).toBeInTheDocument();
    return { dialog, deletes };
  }
  const toasts = () => within(screen.getByRole('region', { name: 'Notifications' }));
  const onFellow = { name: /Also delete from Fellow/ };

  it('deletes a profile from its menu once confirmed, opening on Cancel', async () => {
    const { dialog, deletes } = await openDelete({});
    expect(dialog.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(dialog.queryByRole('checkbox')).toBeNull();
    expect(deletes()).toEqual([]);

    fireEvent.click(dialog.getByRole('button', { name: 'Delete profile' }));
    expect(await screen.findByText('No profiles yet')).toBeInTheDocument();
    expect(deletes()).toEqual(['/api/profiles/prf_lever']);

    expect(toasts().getByRole('status')).toHaveTextContent(/^Deleted “Lever”$/);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('cannot be closed or sent twice while it is deleting', async () => {
    let answer: (r: Response) => void = () => {};
    const { dialog, deletes } = await openDelete(
      {},
      connected,
      () => new Promise((r) => (answer = r)),
    );
    fireEvent.click(dialog.getByRole('button', { name: 'Delete profile' }));

    const deleting = await dialog.findByRole('button', { name: 'Deleting' });
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent.click(deleting);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(deleting).toBeInTheDocument();
    answer(json(204));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(deletes()).toHaveLength(1);
  });

  it('leaves the machine’s copy alone unless asked', async () => {
    const { dialog, deletes } = await openDelete(sent);
    expect(await dialog.findByRole('checkbox', onFellow)).not.toBeChecked();

    fireEvent.click(dialog.getByRole('button', { name: 'Delete profile' }));
    expect(await screen.findByText('No profiles yet')).toBeInTheDocument();
    expect(deletes()).toEqual(['/api/profiles/prf_lever']);
    expect(toasts().getByRole('status')).toHaveTextContent(/The copy on your machine stays/);
  });

  it('deletes it from Fellow too when the box is ticked', async () => {
    const { dialog, deletes } = await openDelete(sent);
    fireEvent.click(await dialog.findByRole('checkbox', onFellow));
    fireEvent.click(dialog.getByRole('button', { name: 'Delete profile' }));

    expect(await screen.findByText('No profiles yet')).toBeInTheDocument();
    expect(deletes()).toEqual(['/api/fellow/profiles/prf_lever']);
    expect(toasts().getByRole('status')).toHaveTextContent(/from Mousetail and Fellow/);
  });

  it.each(['factory', 'drop'] as const)(
    'never offers to delete a %s profile from Fellow',
    async (origin) => {
      const { dialog } = await openDelete({ ...sent, origin });
      expect(dialog.getByText(/Fellow’s original stays on your machine/)).toBeInTheDocument();
      expect(dialog.queryByRole('checkbox')).toBeNull();
    },
  );

  it.each<[string, FellowConnectionStatus]>([
    ['the sign-in has expired', { ...connected, expired: true }],
    ['the account no longer has that machine', { ...connected, devices: [] }],
  ])('says the machine’s copy stays when %s', async (_why, status) => {
    const { dialog } = await openDelete(sent, status);
    expect(await dialog.findByText(/The copy on your machine stays/)).toBeInTheDocument();
    expect(dialog.queryByRole('checkbox')).toBeNull();
  });

  it('keeps the profile and says why when Fellow refuses, so it can be deleted here alone', async () => {
    const answers = [json(424, { error: 'Fellow is down.' }), json(204)];
    const { dialog, deletes } = await openDelete(sent, connected, () => answers.shift()!);
    fireEvent.click(await dialog.findByRole('checkbox', onFellow));
    fireEvent.click(dialog.getByRole('button', { name: 'Delete profile' }));

    await waitFor(() =>
      expect(dialog.getByRole('alert')).toHaveTextContent(
        /still in Mousetail\. Fellow is down\. Try again, or clear the checkbox/,
      ),
    );
    expect(screen.getByRole('heading', { name: 'Lever' })).toBeInTheDocument();

    fireEvent.click(dialog.getByRole('checkbox', onFellow));
    fireEvent.click(dialog.getByRole('button', { name: 'Delete profile' }));
    expect(await screen.findByText('No profiles yet')).toBeInTheDocument();
    expect(deletes()).toEqual(['/api/fellow/profiles/prf_lever', '/api/profiles/prf_lever']);
  });

  it('offers to sign in again when the Fellow session has ended', async () => {
    const { dialog } = await openDelete(sent, connected, () =>
      json(424, { error: 'Sign in to Fellow again.', code: FELLOW_SESSION_EXPIRED }),
    );
    fireEvent.click(await dialog.findByRole('checkbox', onFellow));
    fireEvent.click(dialog.getByRole('button', { name: 'Delete profile' }));

    expect(await dialog.findByRole('link', { name: 'Sign in to Fellow again' })).toHaveAttribute(
      'href',
      '/fellow',
    );
  });

  it('says when Fellow deleted it but Mousetail did not, and a second try finishes it', async () => {
    const answers = [
      json(500, { error: 'Deleted from Fellow, but not from Mousetail.' }),
      json(204),
    ];
    const { dialog } = await openDelete(sent, connected, () => answers.shift()!);
    fireEvent.click(await dialog.findByRole('checkbox', onFellow));
    fireEvent.click(dialog.getByRole('button', { name: 'Delete profile' }));

    await waitFor(() =>
      expect(dialog.getByRole('alert')).toHaveTextContent(
        /^Deleted from Fellow, but not from Mousetail\.$/,
      ),
    );
    fireEvent.click(dialog.getByRole('button', { name: 'Delete profile' }));
    expect(await screen.findByText('No profiles yet')).toBeInTheDocument();
  });

  it('drops a profile already deleted elsewhere from the list when the delete is refused', async () => {
    let gone = false;
    stubFetch((url, init) => {
      if (init?.method === 'DELETE') {
        gone = true;
        return json(404, { error: 'Profile not found' });
      }
      if (url === '/api/fellow/status') return json(200, connected);
      return url === '/api/profiles' ? json(200, gone ? [] : [record(sent)]) : json(404);
    });
    renderPage();
    await choose('Delete');
    const dialog = within(await screen.findByRole('dialog', { name: 'Delete profile?' }));
    fireEvent.click(await dialog.findByRole('checkbox', onFellow));
    fireEvent.click(dialog.getByRole('button', { name: 'Delete profile' }));

    expect(await dialog.findByText('Profile not found')).toBeInTheDocument();
    expect(await screen.findByText('No profiles yet')).toBeInTheDocument();
  });

  it('does not offer to delete, or claim to leave, a copy no longer on the machine', async () => {
    const { dialog } = await openDelete({ ...sent, machineState: 'gone' });
    expect(dialog.queryByRole('checkbox')).toBeNull();
    expect(dialog.queryByText(/on your machine stays/)).toBeNull();
  });

  it('does not claim either way when no answer came back', async () => {
    const { dialog } = await openDelete({}, connected, () =>
      Promise.reject(new TypeError('Failed to fetch')),
    );
    fireEvent.click(dialog.getByRole('button', { name: 'Delete profile' }));

    await waitFor(() =>
      expect(dialog.getByRole('alert')).toHaveTextContent(/this may not have finished/),
    );
    expect(toasts().queryByText('Deleted “Lever”')).toBeNull();
  });

  it('keeps the profile when the delete is cancelled, and returns to its menu', async () => {
    const { dialog, deletes } = await openDelete({});
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'More for Lever' })).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'Lever' })).toBeInTheDocument();
    expect(deletes()).toEqual([]);
  });
});

describe('Profiles while loading', () => {
  it('holds the cards’ places, under the real heading, until the list arrives', async () => {
    stubFetch(() => new Promise<Response>(() => {}));
    const { container } = renderPage();

    expect(screen.getByRole('heading', { name: 'Brew profiles' })).toBeInTheDocument();
    await waitFor(() =>
      expect(
        container.querySelector('.profile-recipes > .profile-recipe .skeleton-block'),
      ).toBeTruthy(),
    );
    expect(container.querySelector('.profile-recipe-foot .skeleton-text')).toBeTruthy();
  });
});
