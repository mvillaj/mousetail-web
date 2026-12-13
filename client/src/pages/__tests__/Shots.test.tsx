import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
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

// `shots` answers the shots list; null holds it in flight.
function serve(shots: Response | null) {
  const fetch = vi.fn((url: string) => {
    if (url.startsWith('/api/shots')) {
      return shots ? Promise.resolve(shots) : new Promise<Response>(() => {});
    }
    return Promise.resolve(json(200, []));
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const renderPage = () =>
  render(
    <MemoryRouter>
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
    const buttons = await screen.findAllByRole('button', { name: 'See the pour' });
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
    await userEvent.click(await screen.findByRole('button', { name: 'See the pour' }));
    // Pressing See the pour pressed its row too: start from nothing loaded, so only the link counts.
    clearPrefetched();
    fetch.mockClear();
    fireEvent.focus(screen.getByRole('link', { name: 'Open the shot' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/shots/shot_1', expect.anything()));
  });
});
