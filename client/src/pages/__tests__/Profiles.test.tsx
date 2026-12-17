import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STOCK_PROFILES,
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
