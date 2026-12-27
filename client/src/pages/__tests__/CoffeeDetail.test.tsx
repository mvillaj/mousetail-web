import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Coffee, Shot, SpareBag } from '@brewlab/shared';
import { LOADING_DELAY_MS } from '../../hooks/useDelayPassed';
import { clearCache, prefetch } from '../../lib/api';
import { shortDate } from '../../lib/format';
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
  spareBags: [],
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

function serve(start: Coffee, shots: Shot[], next?: Coffee, shotsReady?: Promise<void>) {
  const fetch = vi.fn(async (url: string, _init?: RequestInit) => {
    if (
      url === '/api/coffees/cof_1/bags' ||
      url === '/api/coffees/cof_1/finish' ||
      url.startsWith('/api/coffees/cof_1/freezer') ||
      url.startsWith('/api/coffees/cof_1/spares')
    )
      return json(200, next);
    if (url === '/api/coffees/cof_1') return json(200, start);
    if (url.startsWith('/api/shots')) {
      await shotsReady;
      return json(200, shots);
    }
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
        <Route path="/coffees/:id/edit" element={<p>The edit page</p>} />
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

  it("holds the shots' place unseen at first, then shows it while they are still coming", async () => {
    vi.useFakeTimers();
    let land = () => {};
    const landed = new Promise<void>((resolve) => (land = resolve));
    serve(coffee(), [shot('s_1', daysAgo(2))], undefined, landed);
    const { container } = renderPage();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole('heading', { name: 'Kenya Kiambu' })).toBeInTheDocument();
    const bar = container.querySelector('.bag-dialin .skeleton-text');
    expect(bar).toBeInTheDocument();
    expect(bar).not.toBeVisible();
    expect(screen.getByRole('status')).not.toHaveTextContent('Loading shots');

    await act(() => vi.advanceTimersByTimeAsync(LOADING_DELAY_MS));
    expect(bar).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Loading shots');

    land();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(container.querySelector('.skeleton-text')).toBeNull();
  });

  it('keeps the placeholders on screen when the coffee takes over from the page', async () => {
    vi.useFakeTimers();
    let land = () => {};
    const landed = new Promise<void>((resolve) => (land = resolve));
    const never = new Promise<Response>(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url !== '/api/coffees/cof_1') return never;
        await landed;
        return json(200, coffee());
      }),
    );
    const { container } = renderPage();
    await act(() => vi.advanceTimersByTimeAsync(LOADING_DELAY_MS));
    land();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole('heading', { name: 'Kenya Kiambu' })).toBeInTheDocument();
    expect(container.querySelector('.bag-dialin .skeleton-text')).toBeVisible();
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

  it('shows the grind it pulled best at with every decimal', async () => {
    serve(coffee(), [shot('sht_1', daysAgo(1), { grindSetting: 1.25 })]);
    renderPage();
    expect(await screen.findByText(/best at/)).toHaveTextContent('grind 1.25');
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

  it('opens the coffee to edit from its page', async () => {
    serve(coffee(), []);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'More for this coffee' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit coffee' }));
    expect(await screen.findByText('The edit page')).toBeInTheDocument();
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

describe('Coffee page: the freezer', () => {
  const today = dateDaysAgo(0);
  const stint = (frozenOn: string, thawedOn: string | null) => ({
    id: `frz_${frozenOn}`,
    frozenOn,
    thawedOn,
  });
  const bodyOf = (fetch: ReturnType<typeof serve>, url: string) =>
    JSON.parse(String(fetch.mock.calls.find(([u]) => u === url)?.[1]?.body));

  it('freezes the bag from the menu, dated today unless changed, and pauses the dial', async () => {
    const fetch = serve(coffee(), [], coffee({ freezer: [stint(today, null)] }));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'More for this coffee' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Freeze bag' }));
    const dialog = screen.getByRole('dialog', { name: 'Freeze this bag' });
    expect(within(dialog).getByLabelText('Frozen on')).toHaveValue(today);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Freeze bag' }));

    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        '/api/coffees/cof_1/freezer',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    expect(bodyOf(fetch, '/api/coffees/cof_1/freezer')).toEqual({ frozenOn: today });
    expect(
      await screen.findByRole('img', {
        name: /^12 days off roast, in its window, paused in the freezer since/,
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Take out' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Finished the bag' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Log a shot/ })).toBeNull();
  });

  it('holds a frozen bag at the age it went in, says when, and takes it out', async () => {
    const frozen = coffee({ freezer: [stint(dateDaysAgo(4), null)] });
    const fetch = serve(frozen, [], coffee({ freezer: [stint(dateDaysAgo(4), today)] }));
    renderPage();
    expect(
      await screen.findByRole('img', { name: /^8 days off roast, .*paused in the freezer/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/frozen at day/).closest('p')).toHaveTextContent(
      /^In the freezer since .+, frozen at day 8$/,
    );
    expect(screen.getByText(/Take it out to keep dialing in/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Take out' }));
    const dialog = screen.getByRole('dialog', { name: 'Take it out of the freezer' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Take out' }));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        '/api/coffees/cof_1/freezer/out',
        expect.objectContaining({ method: 'PUT' }),
      ),
    );
    expect(bodyOf(fetch, '/api/coffees/cof_1/freezer/out')).toEqual({ thawedOn: today });
    expect(
      await screen.findByRole('img', { name: '8 days off roast, in its window' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Finished the bag' })).toBeInTheDocument();
  });

  it('counts days without freezer time, and keeps the days since roast in view', async () => {
    serve(coffee({ freezer: [stint(dateDaysAgo(9), dateDaysAgo(5))] }), [shot('s_1', daysAgo(2))]);
    renderPage();
    expect(
      await screen.findByRole('img', { name: '8 days off roast, in its window' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/of them in the freezer/).closest('p')).toHaveTextContent(
      '12 days since roast, 4 of them in the freezer',
    );
    expect(screen.getByText(/rule of thumb/)).toBeInTheDocument();
    const row = screen.getByRole('listitem');
    expect(row).toHaveTextContent('day 6, 10 days since roast');
  });

  it('corrects a freezer date entered by mistake', async () => {
    const fetch = serve(
      coffee({ freezer: [stint(dateDaysAgo(9), dateDaysAgo(5))] }),
      [],
      coffee({ freezer: [stint(dateDaysAgo(10), dateDaysAgo(5))] }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'More for this coffee' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Freezer dates' }));
    const dialog = screen.getByRole('dialog', { name: 'Freezer dates' });
    const frozenOn = within(dialog).getByLabelText('Frozen on');
    await userEvent.clear(frozenOn);
    await userEvent.type(frozenOn, dateDaysAgo(10));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    const url = `/api/coffees/cof_1/freezer/frz_${dateDaysAgo(9)}`;
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(url, expect.objectContaining({ method: 'PATCH' })),
    );
    expect(bodyOf(fetch, url)).toEqual({ frozenOn: dateDaysAgo(10), thawedOn: dateDaysAgo(5) });
    expect(
      await screen.findByRole('img', { name: '7 days off roast, still resting' }),
    ).toBeInTheDocument();
  });

  it('lets a bag go back in no earlier than it last came out', async () => {
    serve(coffee({ freezer: [stint(dateDaysAgo(9), dateDaysAgo(5))] }), []);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'More for this coffee' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Freeze bag' }));
    const dialog = screen.getByRole('dialog', { name: 'Freeze this bag' });
    expect(within(dialog).getByLabelText('Frozen on')).toHaveAttribute('min', dateDaysAgo(5));
  });

  it('offers no freezer for a finished bag', async () => {
    serve(coffee({ finishedAt: daysAgo(1) }), []);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'More for this coffee' }));
    expect(screen.queryByRole('menuitem', { name: 'Freeze bag' })).toBeNull();
  });
});

describe('Coffee page: spare bags', () => {
  const today = dateDaysAgo(0);
  const spare = (over: Partial<SpareBag> = {}): SpareBag => ({
    id: 'spr_1',
    roastDate: dateDaysAgo(6),
    addedAt: daysAgo(6),
    freezer: [],
    ...over,
  });
  const bodyOf = (fetch: ReturnType<typeof serve>, url: string) =>
    JSON.parse(String(fetch.mock.calls.find(([u]) => u === url)?.[1]?.body));
  const calledWith = (fetch: ReturnType<typeof serve>, url: string, method: string) =>
    waitFor(() => expect(fetch).toHaveBeenCalledWith(url, expect.objectContaining({ method })));

  it('adds a bag from the menu, straight into the freezer if it says so', async () => {
    const added = spare({
      roastDate: dateDaysAgo(3),
      freezer: [{ id: 'frz_s', frozenOn: today, thawedOn: null }],
    });
    const fetch = serve(coffee(), [], coffee({ spareBags: [added] }));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'More for this coffee' }));
    expect(screen.queryByRole('region', { name: 'Spare bags' })).toBeNull();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Add a bag' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a bag' });
    await userEvent.type(within(dialog).getByLabelText('Roast date'), dateDaysAgo(3));
    expect(within(dialog).queryByLabelText('Frozen on')).toBeNull();
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: "It's going straight into the freezer" }),
    );
    expect(within(dialog).getByLabelText('Frozen on')).toHaveValue(today);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add bag' }));

    await calledWith(fetch, '/api/coffees/cof_1/spares', 'POST');
    expect(bodyOf(fetch, '/api/coffees/cof_1/spares')).toEqual({
      roastDate: dateDaysAgo(3),
      frozenOn: today,
    });
    const list = await screen.findByRole('region', { name: 'Spare bags' });
    expect(within(list).getByText(/In the freezer since/)).toHaveTextContent(
      `In the freezer since ${shortDate(today)}`,
    );
    expect(within(list).getByText(/Paused at day/)).toHaveTextContent(
      'Paused at day 3, still resting',
    );
  });

  it('ages each spare on its own, and freezes or takes out the spare, not the open bag', async () => {
    const sealed = spare();
    const frozen = spare({
      id: 'spr_2',
      roastDate: dateDaysAgo(20),
      freezer: [{ id: 'frz_2', frozenOn: dateDaysAgo(14), thawedOn: null }],
    });
    const start = coffee({ spareBags: [sealed, frozen] });
    const fetch = serve(start, [], start);
    renderPage();
    const list = await screen.findByRole('region', { name: 'Spare bags' });
    const [sealedRow, frozenRow] = within(list).getAllByRole('listitem');
    expect(sealedRow).toHaveTextContent(/Sealed on the shelf\s*Day 6, still resting/);
    expect(frozenRow).toHaveTextContent(
      new RegExp(
        `In the freezer since ${shortDate(dateDaysAgo(14))}\\s*Paused at day 6, still resting`,
      ),
    );
    expect(
      screen.getByRole('img', { name: '12 days off roast, in its window' }),
      'the open bag keeps its own dial',
    ).toBeInTheDocument();

    await userEvent.click(
      within(list).getByRole('button', {
        name: `Freeze the bag roasted ${shortDate(dateDaysAgo(6))}`,
      }),
    );
    const freeze = screen.getByRole('dialog', { name: 'Freeze this bag' });
    await userEvent.click(within(freeze).getByRole('button', { name: 'Freeze bag' }));
    await calledWith(fetch, '/api/coffees/cof_1/spares/spr_1/freezer', 'POST');
    expect(bodyOf(fetch, '/api/coffees/cof_1/spares/spr_1/freezer')).toEqual({ frozenOn: today });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(
      within(list).getByRole('button', {
        name: `Take the bag roasted ${shortDate(dateDaysAgo(20))} out of the freezer`,
      }),
    );
    const takeOut = screen.getByRole('dialog', { name: 'Take it out of the freezer' });
    expect(takeOut).toHaveTextContent(`In the freezer since ${shortDate(dateDaysAgo(14))}`);
    await userEvent.click(within(takeOut).getByRole('button', { name: 'Take out' }));
    await calledWith(fetch, '/api/coffees/cof_1/spares/spr_2/freezer/out', 'PUT');
    expect(fetch.mock.calls.some(([u]) => String(u).startsWith('/api/coffees/cof_1/freezer'))).toBe(
      false,
    );
  });

  it("corrects a spare's freezer dates on that spare", async () => {
    const start = coffee({
      spareBags: [
        spare({ freezer: [{ id: 'frz_1', frozenOn: dateDaysAgo(5), thawedOn: dateDaysAgo(2) }] }),
      ],
    });
    const fetch = serve(start, [], start);
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', {
        name: `More for the bag roasted ${shortDate(dateDaysAgo(6))}`,
      }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'Freezer dates' }));
    const dialog = screen.getByRole('dialog', { name: 'Freezer dates' });
    const frozenOn = within(dialog).getByLabelText('Frozen on');
    expect(frozenOn).toHaveAttribute('min', dateDaysAgo(6));
    await userEvent.clear(frozenOn);
    await userEvent.type(frozenOn, dateDaysAgo(4));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await calledWith(fetch, '/api/coffees/cof_1/spares/spr_1/freezer/frz_1', 'PATCH');
    expect(bodyOf(fetch, '/api/coffees/cof_1/spares/spr_1/freezer/frz_1')).toEqual({
      frozenOn: dateDaysAgo(4),
      thawedOn: dateDaysAgo(2),
    });
  });

  describe('opening the next bag', () => {
    const sealed = spare();
    const frozen = spare({
      id: 'spr_2',
      roastDate: dateDaysAgo(20),
      freezer: [{ id: 'frz_2', frozenOn: dateDaysAgo(14), thawedOn: null }],
    });
    const sealedName = `Bag roasted ${shortDate(dateDaysAgo(6))}, sealed on the shelf`;
    const frozenName = `Bag roasted ${shortDate(dateDaysAgo(20))}, in the freezer`;
    const openDialog = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'Finished the bag' }));
      return screen.getByRole('dialog', { name: 'Finished the bag?' });
    };

    it('offers the spares, a sealed one first, and opens it as it is', async () => {
      const fetch = serve(coffee({ spareBags: [frozen, sealed] }), [], coffee());
      renderPage();
      const dialog = await openDialog();
      expect(within(dialog).getByRole('group', { name: 'Next bag' })).toBeInTheDocument();
      expect(within(dialog).getByRole('radio', { name: sealedName })).toBeChecked();
      expect(within(dialog).queryByLabelText('Roast date on the new bag')).toBeNull();
      expect(within(dialog).queryByLabelText('Taken out of the freezer on')).toBeNull();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Open this bag' }));
      await calledWith(fetch, '/api/coffees/cof_1/bags', 'POST');
      expect(bodyOf(fetch, '/api/coffees/cof_1/bags')).toEqual({
        spareId: 'spr_1',
        thawedOn: null,
      });
    });

    it('takes a frozen spare out on the day it says as it opens', async () => {
      const fetch = serve(coffee({ spareBags: [frozen] }), [], coffee());
      renderPage();
      const dialog = await openDialog();
      expect(within(dialog).getByRole('radio', { name: frozenName })).toBeChecked();
      const out = within(dialog).getByLabelText('Taken out of the freezer on');
      expect(out).toHaveValue(today);
      expect(out).toHaveAttribute('min', dateDaysAgo(14));
      await userEvent.click(within(dialog).getByRole('button', { name: 'Open this bag' }));
      await calledWith(fetch, '/api/coffees/cof_1/bags', 'POST');
      expect(bodyOf(fetch, '/api/coffees/cof_1/bags')).toEqual({
        spareId: 'spr_2',
        thawedOn: today,
      });
    });

    it('still starts a brand new bag when asked to', async () => {
      const fetch = serve(coffee({ spareBags: [sealed] }), [], coffee());
      renderPage();
      const dialog = await openDialog();
      await userEvent.click(within(dialog).getByRole('radio', { name: 'A new bag' }));
      await userEvent.type(
        within(dialog).getByLabelText('Roast date on the new bag'),
        dateDaysAgo(2),
      );
      await userEvent.click(within(dialog).getByRole('button', { name: 'Start the new bag' }));
      await calledWith(fetch, '/api/coffees/cof_1/bags', 'POST');
      expect(bodyOf(fetch, '/api/coffees/cof_1/bags')).toEqual({ roastDate: dateDaysAgo(2) });
    });
  });

  it('points a finished coffee to its spare to keep dialing in', async () => {
    serve(coffee({ finishedAt: `${dateDaysAgo(1)}T08:00:00.000Z`, spareBags: [spare()] }), []);
    renderPage();
    expect(await screen.findByText(/Open a spare bag to keep dialing in\./)).toBeInTheDocument();
    expect(screen.queryByText(/Start a new bag to keep dialing in/)).toBeNull();
  });

  it('removes a spare, and says so when it cannot', async () => {
    const start = coffee({ spareBags: [spare()] });
    let refuse = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/coffees/cof_1/spares/spr_1' && init?.method === 'DELETE') {
          if (refuse) {
            refuse = false;
            return json(404, { error: 'Bag not found' });
          }
          return json(200, coffee());
        }
        if (url === '/api/coffees/cof_1') return json(200, start);
        return json(200, []);
      }),
    );
    renderPage();
    const remove = async () => {
      await userEvent.click(
        await screen.findByRole('button', {
          name: `More for the bag roasted ${shortDate(dateDaysAgo(6))}`,
        }),
      );
      await userEvent.click(screen.getByRole('menuitem', { name: 'Remove bag' }));
    };
    await remove();
    const list = screen.getByRole('region', { name: 'Spare bags' });
    expect(await within(list).findByText('Bag not found')).toBeInTheDocument();
    await remove();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Spare bags' })).toBeNull());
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
