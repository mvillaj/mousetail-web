import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOADING_DELAY_MS } from '../../hooks/useDelayPassed';
import { clearPrefetched, useApi } from '../../lib/api';
import { DASHBOARD } from '../dashboardRequests';
import Shots from '../Shots';

const shot = {
  id: 'shot_1',
  coffeeId: 'cof_1',
  coffeeName: 'Kenya',
  grinderName: null,
  brewedAt: new Date().toISOString(),
  doseG: 18,
  yieldG: 36,
  shotTimeS: 28,
  grindSetting: 12,
  grindMicrons: null,
  rating: 4,
  tasteBalance: 0,
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// `shots` answers the shots list; null holds it in flight. `coffees` answers the filter's list, or
// is a Response to stand for a failure. `stats` answers the totals.
function serve(shots: Response | null, coffees: unknown[] | Response = [], stats: unknown = {}) {
  const fetch = vi.fn((url: string) => {
    if (url === '/api/shots/meta/stats') return Promise.resolve(json(200, stats));
    if (url.startsWith('/api/coffees') && coffees instanceof Response) {
      return Promise.resolve(coffees.clone());
    }
    if (url.startsWith('/api/shots')) {
      return shots ? Promise.resolve(shots.clone()) : new Promise<Response>(() => {});
    }
    return Promise.resolve(json(200, url.startsWith('/api/coffees') ? coffees : []));
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const renderPage = (url = '/shots') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Shots />
    </MemoryRouter>,
  );

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Shot log loading', () => {
  it('says nothing about an empty log while the shots are on their way', () => {
    vi.useFakeTimers();
    serve(null);
    renderPage();
    expect(screen.queryByText('No shots here yet')).toBeNull();
    expect(screen.queryByText(/\d+ shots/)).toBeNull();
    // A quick load never sees the placeholder.
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByRole('status')).toHaveTextContent('Loading shots');
    expect(screen.queryByText('No shots here yet')).toBeNull();
  });

  // The count sits beside the coffee filter; drawn late, it would push the filter aside.
  it("holds the shot count's place with the placeholder, not before it", () => {
    vi.useFakeTimers();
    serve(null);
    renderPage();
    const countPlaceholder = () => document.querySelector('.logbook-count .skeleton-text');
    expect(countPlaceholder()).toBeNull();

    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(countPlaceholder()).toBeTruthy();
    expect(countPlaceholder()?.closest('[aria-hidden="true"]')).toBeTruthy();
  });

  it("doesn't hold the count's place for shots that failed to load", async () => {
    serve(json(500, { error: 'The server fell over' }));
    renderPage();
    await screen.findByText(/Couldn't load your shots/);
    await act(() => new Promise((done) => setTimeout(done, LOADING_DELAY_MS * 2)));
    expect(document.querySelector('.logbook-count')).toBeNull();
  });

  // A quick answer for a new filter MUST NOT flash the count's placeholder beside a blank list.
  it('waits out the delay again before holding the count for a new filter', async () => {
    const kenya = { id: 'cof_1', name: 'Kenya', roaster: 'Roaster', shotCount: 3 };
    serve(json(200, [shot]), [kenya]);
    renderPage();
    expect(await screen.findByText('1 shot')).toBeInTheDocument();
    await screen.findByRole('option', { name: /Kenya/ });
    // Long past the first load's delay.
    await act(() => new Promise((done) => setTimeout(done, LOADING_DELAY_MS * 2)));

    vi.useFakeTimers();
    serve(null, [kenya]);
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by coffee' }), {
      target: { value: 'cof_1' },
    });
    const countPlaceholder = () => document.querySelector('.logbook-count .skeleton-text');
    expect(screen.queryByText('1 shot')).toBeNull();
    expect(countPlaceholder()).toBeNull();

    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(countPlaceholder()).toBeTruthy();
  });

  it('says the log is empty once the server says so', async () => {
    serve(json(200, []));
    renderPage();
    expect(await screen.findByText('No shots here yet')).toBeTruthy();
    expect(screen.getByText('0 shots')).toBeTruthy();
  });

  it('says why when the shots could not be loaded, not that there are none', async () => {
    serve(json(500, { error: 'The server fell over' }));
    renderPage();
    expect(await screen.findByText(/Couldn't load your shots: The server fell over/)).toBeTruthy();
    expect(screen.queryByText('No shots here yet')).toBeNull();
  });

  it("draws the dashboard's shots at once, coming from the dashboard", async () => {
    serve(json(200, [shot]));
    // The dashboard's own read of its shots, then leaving it.
    const dashboard = renderHook(() => useApi(DASHBOARD.shots));
    await waitFor(() => expect(dashboard.result.current.data).not.toBeNull());
    dashboard.unmount();

    renderPage();
    expect(screen.getByRole('link', { name: 'Kenya' })).toBeTruthy();
  });
});

describe('Shot log: poured shots', () => {
  it('opens the photo of the cup from its row without leaving the log', async () => {
    serve(
      json(200, [
        { ...shot, milkDrink: 'latte', latteArt: 'swan', photoUrl: '/api/photos/p1' },
        { ...shot, id: 'shot_2', photoUrl: null },
      ]),
    );
    render(
      <MemoryRouter initialEntries={['/shots']}>
        <Routes>
          <Route path="/shots" element={<Shots />} />
          <Route path="/shots/:id" element={<h1>Shot page</h1>} />
        </Routes>
      </MemoryRouter>,
    );
    const buttons = await screen.findAllByRole('button', { name: /^See the pour/ });
    expect(buttons).toHaveLength(1);
    await userEvent.click(buttons[0]);

    expect(screen.getByRole('dialog', { name: 'Latte · swan' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /^The cup from/ })).toHaveAttribute(
      'src',
      '/api/photos/p1',
    );
    expect(screen.queryByRole('heading', { name: 'Shot page' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Open the shot' })).toHaveAttribute(
      'href',
      '/shots/shot_1',
    );
  });
});

describe('Shot log: before a shot is opened', () => {
  afterEach(() => clearPrefetched());

  it("starts loading the shot's page and its cup photo when the row is pressed", async () => {
    const fetch = serve(json(200, [{ ...shot, photoUrl: '/api/photos/p1' }]));
    const preloaded: string[] = [];
    vi.stubGlobal(
      'Image',
      class {
        set src(url: string) {
          preloaded.push(url);
        }
      },
    );
    renderPage();
    const link = await screen.findByRole('link', { name: 'Kenya' });
    const row = link.closest('tr');
    if (!row) throw new Error('No row');
    fireEvent.pointerDown(row);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/shots/shot_1', expect.anything()));
    expect(preloaded).toEqual(['/api/photos/p1']);
  });

  it('starts loading the shot from the pour window, before Open the shot is clicked', async () => {
    const fetch = serve(json(200, [{ ...shot, milkDrink: 'latte', photoUrl: '/api/photos/p1' }]));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /^See the pour/ }));
    // Pressing See the pour pressed its row too: start from nothing loaded, so only the link counts.
    clearPrefetched();
    fetch.mockClear();
    fireEvent.focus(screen.getByRole('link', { name: 'Open the shot' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/shots/shot_1', expect.anything()));
  });
});

const at = (y: number, m: number, d: number, h: number, min = 0) =>
  new Date(y, m, d, h, min).toISOString();

describe('Shot log: the logbook', () => {
  it('puts each local day under its own heading, with the time on every pull', async () => {
    serve(
      json(200, [
        { ...shot, id: 'a', brewedAt: at(2025, 2, 9, 9, 5) },
        { ...shot, id: 'b', brewedAt: at(2025, 2, 9, 7, 40) },
        { ...shot, id: 'c', brewedAt: at(2025, 2, 7, 8, 15) },
      ]),
    );
    renderPage();
    const days = await screen.findAllByRole('rowheader');
    expect(days.map((d) => d.textContent)).toEqual([
      expect.stringMatching(/Sunday.*9/),
      expect.stringMatching(/Friday.*7/),
    ]);
    expect(screen.getAllByRole('row').filter((r) => r.className === 'clickable')).toHaveLength(3);
    expect(screen.getByText(/9:05/)).toBeInTheDocument();
  });

  it('says the taste in words, and names each row action after its shot', async () => {
    serve(json(200, [{ ...shot, tasteBalance: -1, photoUrl: '/api/photos/p1' }]));
    renderPage();
    expect(await screen.findByText('Leaning sour')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^See the pour: Kenya, Today at / })).toBeTruthy();
    expect(
      screen.getByRole('link', { name: /^Log another like this: Kenya, Today at / }),
    ).toBeTruthy();
  });

  it('names the taste on the cup itself, and in a tooltip where only the cup shows', async () => {
    const user = userEvent.setup();
    serve(json(200, [{ ...shot, tasteBalance: 1 }]));
    renderPage();
    await user.hover(await screen.findByRole('button', { name: 'Leaning bitter' }));
    await waitFor(() =>
      expect(document.querySelector('.tooltip')).toHaveTextContent('Leaning bitter'),
    );
  });

  it('holds no place for microns when no shot in the log has them', async () => {
    serve(json(200, [shot]));
    renderPage();
    await screen.findByText('1 shot');
    expect(document.querySelectorAll('.logbook-microns')).toHaveLength(0);
  });

  it('holds a place for microns on every row once one shot has them', async () => {
    serve(
      json(200, [
        { ...shot, grindMicrons: 420 },
        { ...shot, id: 'shot_2' },
      ]),
    );
    renderPage();
    expect(await screen.findByText('420µm')).toBeInTheDocument();
    expect([...document.querySelectorAll('.logbook-microns')].map((el) => el.textContent)).toEqual([
      '420µm',
      '',
    ]);
  });

  it('shows a grind setting with every decimal it was logged with', async () => {
    serve(
      json(200, [
        { ...shot, grindSetting: 1.25 },
        { ...shot, id: 'shot_2', grindSetting: 1.3 },
        { ...shot, id: 'shot_3', grindSetting: 2 },
      ]),
    );
    renderPage();
    await screen.findByText('3 shots');
    // The trailing zeros are invisible, holding the decimal points in line.
    const cells = [...document.querySelectorAll('td[data-label="Grind"]')];
    expect(cells.map((td) => td.textContent)).toEqual(['1.25', '1.30', '2.00']);
    expect(cells.map((td) => td.querySelector('[aria-hidden="true"]')?.textContent ?? '')).toEqual([
      '',
      '0',
      '.00',
    ]);
  });

  it('counts one shot as one shot', async () => {
    serve(json(200, [shot]));
    renderPage();
    expect(await screen.findByText('1 shot')).toBeInTheDocument();
  });

  it('says when the list stops at the limit rather than giving a count it cannot know', async () => {
    serve(
      json(
        200,
        Array.from({ length: 200 }, (_, i) => ({ ...shot, id: `s${i}` })),
      ),
    );
    renderPage();
    expect(await screen.findByText('Your latest 200 shots')).toBeInTheDocument();
  });

  it('gives the whole count when the list stops short of it', async () => {
    const full = Array.from({ length: 200 }, (_, i) => ({ ...shot, id: `s${i}` }));
    serve(json(200, full), [], { total: 216 });
    renderPage();
    expect(await screen.findByText('Latest 200 of 216 shots')).toBeInTheDocument();
  });

  it('does not call a complete list of exactly the limit cut short', async () => {
    const full = Array.from({ length: 200 }, (_, i) => ({ ...shot, id: `s${i}` }));
    serve(json(200, full), [], { total: 200 });
    renderPage();
    expect(await screen.findByText('200 shots')).toBeInTheDocument();
  });

  it('moves Today to Yesterday at midnight on a log left open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 11, 14, 23, 59));
    serve(json(200, [{ ...shot, brewedAt: new Date(2026, 11, 14, 9, 5).toISOString() }]));
    renderPage();
    expect(await screen.findByText('Today')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(2 * 60_000));
    expect(await screen.findByText('Yesterday')).toBeInTheDocument();
  });
});

describe('Shot log: the coffee filter', () => {
  const kenya = { id: 'cof_1', name: 'Kenya', roaster: 'Prodigal' };

  it('keeps the chosen coffee in the address, so coming back keeps it', async () => {
    const fetch = serve(json(200, [shot]), [kenya]);
    render(
      <MemoryRouter initialEntries={['/shots']}>
        <Routes>
          <Route
            path="/shots"
            element={
              <>
                <Shots />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    const filter = await screen.findByRole('combobox', { name: 'Filter by coffee' });
    await screen.findByRole('option', { name: 'Kenya · Prodigal' });
    await userEvent.selectOptions(filter, 'cof_1');
    expect(screen.getByTestId('location')).toHaveTextContent('?coffee=cof_1');
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/api/shots?coffeeId=cof_1&limit=200', expect.anything()),
    );
  });

  it('says a filtered coffee has no shots, not that the log is empty, and offers the rest', async () => {
    serve(json(200, []), [kenya]);
    renderPage('/shots?coffee=cof_1');
    expect(await screen.findByText('No shots of Kenya yet')).toBeInTheDocument();
    expect(screen.queryByText('No shots here yet')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Show all coffees' }));
    expect(screen.getByRole('combobox', { name: 'Filter by coffee' })).toHaveValue('');
  });

  it('can still be cleared when the coffees fail to load', async () => {
    serve(json(200, [shot]), json(500, { error: 'down' }));
    render(
      <MemoryRouter initialEntries={['/shots?coffee=cof_1']}>
        <Shots />
        <LocationProbe />
      </MemoryRouter>,
    );
    const filter = await screen.findByRole('combobox', { name: 'Filter by coffee' });
    await screen.findByText('Kenya');
    expect(filter).toHaveValue('cof_1');
    expect(screen.getByRole('option', { name: 'Selected coffee' })).toBeInTheDocument();
    await userEvent.selectOptions(filter, '');
    expect(screen.getByTestId('location')).toBeEmptyDOMElement();
  });

  it('opens a shot with the filtered log to come back to', async () => {
    serve(json(200, [shot]), [kenya]);
    render(
      <MemoryRouter initialEntries={['/shots?coffee=cof_1']}>
        <Routes>
          <Route path="/shots" element={<Shots />} />
          <Route path="/shots/:id" element={<BackProbe />} />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.click(await screen.findByRole('link', { name: 'Kenya' }));
    expect(screen.getByTestId('back')).toHaveTextContent('/shots?coffee=cof_1');
  });

  it('shows the whole log for a coffee that is not on the shelf', async () => {
    const fetch = serve(json(200, [shot]), [kenya]);
    renderPage('/shots?coffee=cof_gone');
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/api/shots?limit=200', expect.anything()),
    );
    expect(screen.getByRole('combobox', { name: 'Filter by coffee' })).toHaveValue('');
  });
});

function BackProbe() {
  const { state } = useLocation();
  return <p data-testid="back">{(state as { back?: string } | null)?.back}</p>;
}

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{location.search}</p>;
}
