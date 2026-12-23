import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STOCK_PROFILES,
  formatRatio,
  roundF,
  totalDurationS,
  yieldG,
  type AiStatus,
  type BrewProfileRecord,
  type Coffee,
} from '@brewlab/shared';
import { ToastProvider } from '../../components/Toast';
import Profiles from '../Profiles';

let ai: AiStatus;
vi.mock('../../lib/ai', () => ({ useAi: () => ai }));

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
    origin: 'local',
    sourceDeviceId: null,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  } satisfies BrewProfileRecord;

  it('takes the next free name when that stock profile is already on the shelf', async () => {
    const posted: { name: string; profile: { name: string } }[] = [];
    stubFetch((url, init) => {
      if (url === '/api/profiles' && init?.method === 'POST') {
        posted.push(JSON.parse(String(init.body)));
        return json(201, { id: 'prf_new' });
      }
      if (url === '/api/profiles') return json(200, [lever]);
      return json(200, []);
    });
    renderPage();
    await screen.findByText('Lever');
    openPicker();
    fireEvent.click(screen.getByRole('button', { name: /Use a Fellow profile/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Lever/ }));

    expect(await screen.findByText('opened profile')).toBeInTheDocument();
    expect(posted[0]).toMatchObject({ name: 'Lever copy', profile: { name: 'Lever copy' } });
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
  const classic = STOCK_PROFILES.find((p) => p.name === 'Classic 9 Bar')!;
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
              name: 'Classic 9 Bar',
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
    const classicSheet = screen.getByRole('heading', { name: 'Classic 9 Bar' }).closest('article')!;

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

  it('duplicates a profile once from its menu, then opens the copy', async () => {
    let answer: (r: Response) => void = () => {};
    const fetch = stubFetch((url) => {
      if (url === '/api/profiles/prf_lever/clone') return new Promise((r) => (answer = r));
      return url === '/api/profiles' ? json(200, [record({})]) : json(404);
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'More for Lever' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    // Asking again while the first is on its way makes no second copy.
    fireEvent.click(screen.getByRole('button', { name: 'More for Lever' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicating…' }));
    await waitFor(() =>
      expect(fetch.mock.calls.filter(([url]) => url.endsWith('/clone'))).toHaveLength(1),
    );
    answer(json(201, record({ id: 'prf_copy', name: 'Lever copy' })));

    expect(await screen.findByText('prf_copy')).toBeInTheDocument();
    const calls = fetch.mock.calls.filter(([url]) => url.endsWith('/clone'));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[1]?.method).toBe('POST');
  });

  it('stays where the person went when the copy arrives after they left', async () => {
    let answer: (r: Response) => void = () => {};
    const fetch = stubFetch((url) => {
      if (url === '/api/profiles/prf_lever/clone') return new Promise((r) => (answer = r));
      return url === '/api/profiles' ? json(200, [record({})]) : json(404);
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'More for Lever' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    await waitFor(() =>
      expect(fetch.mock.calls.some(([url]) => url.endsWith('/clone'))).toBe(true),
    );
    fireEvent.click(screen.getByRole('link', { name: 'Lever' }));
    expect(screen.getByText('prf_lever')).toBeInTheDocument();

    await act(async () => {
      answer(json(201, record({ id: 'prf_copy' })));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByText('prf_lever')).toBeInTheDocument();
    expect(screen.queryByText('prf_copy')).toBeNull();
  });

  it('keeps an open New profile dialog when the copy arrives, and lists the copy', async () => {
    let answer: (r: Response) => void = () => {};
    let copied = false;
    const copy = record({ id: 'prf_copy', name: 'Lever copy' });
    const fetch = stubFetch((url) => {
      if (url === '/api/profiles/prf_lever/clone') return new Promise((r) => (answer = r));
      return url === '/api/profiles'
        ? json(200, copied ? [record({}), copy] : [record({})])
        : json(404);
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'More for Lever' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    await waitFor(() =>
      expect(fetch.mock.calls.some(([url]) => url.endsWith('/clone'))).toBe(true),
    );
    openPicker();
    copied = true;
    answer(json(201, copy));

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
    fireEvent.click(await screen.findByRole('button', { name: 'More for Lever' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));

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
    fireEvent.click(await screen.findByRole('button', { name: 'More for Lever' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));

    const toasts = screen.getByRole('region', { name: 'Notifications' });
    expect(await within(toasts).findByText('Couldn’t duplicate “Lever”')).toBeInTheDocument();
    expect(within(toasts).getByText('The server fell over')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'More for Lever' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    expect(await screen.findByText('prf_copy')).toBeInTheDocument();
  });

  it('deletes a profile from its menu once confirmed', async () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal('confirm', confirm);
    let deleted = false;
    const fetch = stubFetch((url, init) => {
      if (url === '/api/profiles/prf_lever' && init?.method === 'DELETE') {
        deleted = true;
        return json(204);
      }
      if (url === '/api/profiles') return json(200, deleted ? [] : [record({})]);
      return json(404);
    });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'More for Lever' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    expect(await screen.findByText('No profiles yet')).toBeInTheDocument();
    expect(
      fetch.mock.calls.some(
        ([url, init]) => url === '/api/profiles/prf_lever' && init?.method === 'DELETE',
      ),
    ).toBe(true);
    expect(confirm).toHaveBeenCalledWith('Delete “Lever”? This cannot be undone.');
  });

  it('says why a profile could not be deleted, and keeps it on the list', async () => {
    vi.stubGlobal(
      'confirm',
      vi.fn(() => true),
    );
    stubFetch((url, init) => {
      if (init?.method === 'DELETE') return json(500, { error: 'The server fell over' });
      return url === '/api/profiles' ? json(200, [record({})]) : json(404);
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'More for Lever' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    const toasts = screen.getByRole('region', { name: 'Notifications' });
    expect(await within(toasts).findByText('Couldn’t delete “Lever”')).toBeInTheDocument();
    expect(within(toasts).getByText('The server fell over')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Lever' })).toBeInTheDocument();
  });

  it('keeps the profile when the delete is cancelled, and says a sent one stays on the machine', async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const fetch = stubFetch((url) =>
      url === '/api/profiles' ? json(200, [record({ syncState: 'pushed' })]) : json(404),
    );
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'More for Lever' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    expect(confirm).toHaveBeenCalledWith(
      'Delete “Lever”? This cannot be undone. The copy on your machine stays.',
    );
    expect(screen.getByRole('heading', { name: 'Lever' })).toBeInTheDocument();
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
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
