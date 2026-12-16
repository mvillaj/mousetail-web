import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Coffee, Shot } from '@brewlab/shared';
import { LOADING_DELAY_MS } from '../../hooks/useDelayPassed';
import { clearCache, prefetch } from '../../lib/api';
import CoffeeDetail from '../CoffeeDetail';
import { coffeeRequests } from '../coffeeRequests';

vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ user: { id: 'usr_1', displayName: 'Ada Lovelace' } }),
}));
vi.mock('../../lib/ai', () => ({ useAi: () => ({ enabled: true }) }));
vi.mock('../../lib/machines', () => ({
  useMachines: () => ({
    machines: [],
    active: null,
    capabilities: { profiling: 'none', cloud: null },
    ready: true,
    reload: vi.fn(),
  }),
}));

const DAY = 86400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString();
const dateDaysAgo = (n: number) => new Date(Date.now() - n * DAY).toLocaleDateString('en-CA');

const coffee = (over: Partial<Coffee> = {}): Coffee => ({
  id: 'cof_1',
  ownerId: 'usr_1',
  ownerName: 'Ada Lovelace',
  name: 'Kenya Kiambu',
  roaster: 'Sey',
  origin: 'Kenya',
  region: 'Kiambu',
  producer: null,
  varietal: 'SL28',
  process: 'washed',
  roastLevel: 'light',
  altitudeMasl: 1800,
  roastDate: dateDaysAgo(12),
  tastingNotes: ['blackcurrant', 'tomato', 'cane sugar'],
  url: null,
  notes: null,
  isPublic: false,
  clonedFromId: null,
  createdAt: daysAgo(40),
  pinnedAt: null,
  finishedAt: null,
  bagOpenedAt: daysAgo(10),
  freezer: [],
  photoUrl: null,
  pastBags: [
    {
      id: 'bag_1',
      roastDate: dateDaysAgo(45),
      openedAt: daysAgo(40),
      finishedAt: daysAgo(10),
      freezer: [],
    },
  ],
  ...over,
});

const shot = (id: string, brewedAt: string, over: Partial<Shot> = {}) =>
  ({
    id,
    userId: 'usr_1',
    coffeeId: 'cof_1',
    grinderId: null,
    machineId: null,
    profileId: null,
    brewedAt,
    grindSetting: 12,
    doseG: 18,
    yieldG: 36,
    shotTimeS: 28,
    rating: 4,
    tasteBalance: 0,
    flavourNotes: [],
    notes: null,
    ...over,
  }) as Shot;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function serve(start: Coffee, shots: Shot[], next?: Coffee) {
  const fetch = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url === '/api/coffees/cof_1/bags' || url === '/api/coffees/cof_1/finish')
      return json(200, next);
    if (url === '/api/coffees/cof_1') return json(200, start);
    if (url.startsWith('/api/shots')) return json(200, shots);
    return json(200, []);
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/coffees/cof_1']}>
      <Routes>
        <Route path="/coffees/:id" element={<CoffeeDetail />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => vi.stubGlobal('scrollTo', vi.fn()));
afterEach(() => {
  clearCache();
  vi.unstubAllGlobals();
});

describe('Coffee page: loading', () => {
  afterEach(() => vi.useRealTimers());

  it('holds a page-shaped placeholder back, then shows it while the coffee is still coming', () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
    const { container } = renderPage();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByRole('status')).toHaveTextContent('Loading coffee');
    expect(container.querySelector('.bag-photo')).toBeInTheDocument();
  });

  it('draws the whole page at once when it was loaded ahead, as a card does', async () => {
    serve(coffee(), [shot('s_1', daysAgo(2))]);
    prefetch(Object.values(coffeeRequests('cof_1')));
    // Let both answers land, as they do while the card's click becomes a navigation.
    await new Promise((r) => setTimeout(r, 0));
    renderPage();
    expect(screen.getByRole('heading', { name: 'Kenya Kiambu' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });
});

describe('Coffee page', () => {
  it("shows how fresh the bag is and reads the roaster's label", async () => {
    serve(coffee(), []);
    renderPage();
    expect(
      await screen.findByRole('img', { name: '12 days off roast, in its window' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('term').map((t) => t.textContent)).toEqual([
      'Origin',
      'Process',
      'Varietal',
      'Altitude',
      'Roast',
    ]);
    expect(screen.getByText('Kenya, Kiambu')).toBeInTheDocument();
    expect(screen.getByText('SL28')).toBeInTheDocument();
    expect(screen.getByText('Tastes of blackcurrant, tomato and cane sugar')).toBeInTheDocument();
  });

  it('reads a roast date ahead of today as roasted today', async () => {
    serve(coffee({ roastDate: dateDaysAgo(-3) }), []);
    renderPage();
    expect(
      await screen.findByRole('img', { name: '0 days off roast, still resting' }),
    ).toBeInTheDocument();
  });

  it('groups shots by the bag they came from, with each one’s day off roast', async () => {
    serve(coffee(), [shot('s_new', daysAgo(2)), shot('s_old', daysAgo(20))]);
    renderPage();
    const thisBag = (await screen.findByRole('heading', { name: /^This bag/ })).closest('section');
    const earlier = screen.getByRole('heading', { name: /^Bag roasted/ }).closest('section');
    expect(within(thisBag as HTMLElement).getAllByRole('listitem')).toHaveLength(1);
    expect(within(thisBag as HTMLElement).getByText('10')).toBeInTheDocument();
    expect(within(earlier as HTMLElement).getAllByRole('listitem')).toHaveLength(1);
    expect(within(earlier as HTMLElement).getByText('25')).toBeInTheDocument();
  });

  it('starts a new bag with its roast date, and the dial starts again from it', async () => {
    const fetch = serve(
      coffee(),
      [],
      coffee({ roastDate: dateDaysAgo(3), bagOpenedAt: daysAgo(0) }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Finished the bag' }));
    const dialog = screen.getByRole('dialog', { name: 'Finished the bag?' });
    await userEvent.type(
      within(dialog).getByLabelText('Roast date on the new bag'),
      dateDaysAgo(3),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Start the new bag' }));

    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        '/api/coffees/cof_1/bags',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    const call = fetch.mock.calls.find(([url]) => url === '/api/coffees/cof_1/bags');
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ roastDate: dateDaysAgo(3) });
    expect(
      await screen.findByRole('img', { name: '3 days off roast, still resting' }),
    ).toBeInTheDocument();
  });

  it('marks the bag finished without a new one, and stops logging shots to it', async () => {
    const fetch = serve(coffee(), [shot('s_1', daysAgo(2))], coffee({ finishedAt: daysAgo(0) }));
    renderPage();
    expect(await screen.findByRole('link', { name: /Log a shot/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Finished the bag' }));
    await userEvent.click(screen.getByRole('button', { name: 'No new bag yet' }));

    expect(fetch).toHaveBeenCalledWith(
      '/api/coffees/cof_1/finish',
      expect.objectContaining({ method: 'PUT' }),
    );
    expect(await screen.findByRole('img', { name: /^Bag finished/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Log a shot/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Start a new bag' }));
    const dialog = screen.getByRole('dialog', { name: 'Start a new bag' });
    expect(
      within(dialog).getByRole('button', { name: 'Put it back on the shelf' }),
    ).toBeInTheDocument();
  });

  it('edits the coffee from its page', async () => {
    serve(coffee(), []);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'More for this coffee' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit coffee' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit coffee' });
    expect(within(dialog).getByDisplayValue('Kenya Kiambu')).toBeInTheDocument();
  });

  it('says when a bag change fails, and keeps the bag as it was', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url === '/api/coffees/cof_1/finish') return json(500, { error: 'The server fell over' });
      if (url === '/api/coffees/cof_1') return json(200, coffee());
      return json(200, []);
    });
    vi.stubGlobal('fetch', fetch);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Finished the bag' }));
    await userEvent.click(screen.getByRole('button', { name: 'No new bag yet' }));
    expect(await screen.findByText(/The server fell over/)).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: '12 days off roast, in its window' }),
    ).toBeInTheDocument();
  });

  it("shows someone else's coffee without any of the bag's controls", async () => {
    serve(coffee({ ownerId: 'usr_2', pastBags: undefined, bagOpenedAt: null }), []);
    renderPage();
    await screen.findByRole('heading', { name: 'Kenya Kiambu' });
    expect(screen.queryByRole('button', { name: 'Finished the bag' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More for this coffee' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Log a shot/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Explore/ })).toHaveAttribute('href', '/explore');
  });
});

describe('Coffee page while its shots load', () => {
  it('says nothing about logging a first shot until the shots arrive', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url.startsWith('/api/shots')
          ? new Promise<Response>(() => {})
          : Promise.resolve(json(200, url === '/api/coffees/cof_1' ? coffee() : [])),
      ),
    );
    renderPage();
    await screen.findByRole('heading', { name: 'Dialing in' });
    expect(screen.queryByText(/Log a shot of this bag/)).toBeNull();
    expect(screen.queryByText('No shots of this coffee yet')).toBeNull();
  });

  it('says why when its shots could not be loaded', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.startsWith('/api/shots')
          ? json(500, { error: 'The server fell over' })
          : json(200, url === '/api/coffees/cof_1' ? coffee() : []),
      ),
    );
    renderPage();
    expect(
      await screen.findByText(/Couldn't load shots of this coffee: The server fell over/),
    ).toBeTruthy();
    expect(screen.queryByText('No shots of this coffee yet')).toBeNull();
  });
});
