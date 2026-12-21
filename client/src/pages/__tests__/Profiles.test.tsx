import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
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

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/profiles']}>
      <Routes>
        <Route path="/profiles" element={<Profiles />} />
        <Route path="/profiles/new" element={<EditorStub />} />
        <Route path="/profiles/:id" element={<p>opened profile</p>} />
      </Routes>
    </MemoryRouter>,
  );

const openPicker = () => fireEvent.click(screen.getByRole('button', { name: 'New profile' }));

beforeEach(() => {
  ai = { enabled: true };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('Profiles picker, starting from a coffee', () => {
  it('designs a profile for the chosen coffee and opens it unsaved in the editor', async () => {
    const fetch = stubFetch((url) => {
      if (url === '/api/profiles') return json(200, []);
      if (url === '/api/coffees') return json(200, [coffee({})]);
      if (url === '/api/ai/suggest-profile/cof_1')
        return json(200, {
          profile: { id: 'draft', name: 'Kiambu', stages: [] },
          rationale: 'Dense and bright, so hotter and longer.',
          coffeeName: 'Kenya Kiambu',
        });
      return json(404);
    });
    renderPage();
    openPicker();

    fireEvent.click(await screen.findByRole('button', { name: /Kenya Kiambu/ }));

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

  it('holds the other coffees while one is designing', async () => {
    let answer: (r: Response) => void = () => {};
    stubFetch((url) => {
      if (url === '/api/profiles') return json(200, []);
      if (url === '/api/coffees')
        return json(200, [coffee({}), coffee({ id: 'cof_2', name: 'Ethiopia Guji' })]);
      // Left hanging so the in-flight state can be looked at.
      if (url.startsWith('/api/ai/')) return new Promise<Response>((r) => (answer = r));
      return json(404);
    });
    renderPage();
    openPicker();

    const kiambu = await screen.findByRole('button', { name: /Kenya Kiambu/ });
    fireEvent.click(kiambu);

    await waitFor(() => expect(kiambu).toHaveAttribute('aria-busy', 'true'));
    expect(screen.getByText('Designing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ethiopia Guji/ })).toBeDisabled();
    answer(json(503, { error: 'nope' }));
  });

  it('shows why a suggestion failed and lets you pick again', async () => {
    stubFetch((url) => {
      if (url === '/api/profiles') return json(200, []);
      if (url === '/api/coffees') return json(200, [coffee({})]);
      if (url === '/api/ai/suggest-profile/cof_1')
        return json(429, { error: 'You have used this month’s AI budget.' });
      return json(404);
    });
    renderPage();
    openPicker();

    const tile = await screen.findByRole('button', { name: /Kenya Kiambu/ });
    fireEvent.click(tile);

    expect(await screen.findByText('You have used this month’s AI budget.')).toBeInTheDocument();
    expect(tile).toBeEnabled();
  });

  it('explains instead of listing coffees when AI is off', async () => {
    ai = { enabled: false, reason: 'Set ANTHROPIC_API_KEY on the server.' };
    stubFetch((url) => {
      if (url === '/api/profiles') return json(200, []);
      if (url === '/api/coffees') return json(200, [coffee({})]);
      return json(404);
    });
    renderPage();
    openPicker();

    expect(screen.getByText('Set ANTHROPIC_API_KEY on the server.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Kenya Kiambu/ })).not.toBeInTheDocument();
    // The factory starts are still there.
    expect(screen.getByRole('button', { name: /Blank profile/ })).toBeInTheDocument();
  });

  it('points to the coffees page when there are none yet', async () => {
    stubFetch((url) => {
      if (url === '/api/profiles') return json(200, []);
      if (url === '/api/coffees') return json(200, []);
      return json(404);
    });
    renderPage();
    openPicker();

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
