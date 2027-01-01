import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILT_IN_MACHINES, suggestNextShot, type Coffee, type Shot } from '@brewlab/shared';
import { clearCache } from '../../lib/api';
import { hasUnsavedWork } from '../../lib/unsaved';
import { fakeScale } from '../../test/fakeScale';
import LogShot from '../LogShot';

const spec = BUILT_IN_MACHINES.find((m) => m.id === 'generic-espresso')!;
const machine = {
  id: 'mch_1',
  userId: 'usr_1',
  builtInId: spec.id,
  name: 'Espresso machine',
  capabilities: spec.capabilities,
  limits: spec.limits,
  isDefault: true,
  notes: null,
  createdAt: '2026-10-11T00:00:00Z',
};
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ user: { tempUnit: 'F' } }) }));
vi.mock('../../lib/machines', () => ({
  useMachines: () => ({ machines: [machine], active: machine }),
}));

const noFreezer: Coffee['freezer'] = [];
const coffee = (id: string, name: string, finishedAt: string | null = null) =>
  ({ id, name, roaster: 'Sey', finishedAt, freezer: noFreezer }) as Coffee;
const COFFEES = [coffee('cof_a', 'Alpha'), coffee('cof_b', 'Beta'), coffee('cof_x', 'Done', 'x')];

const shot = (id: string, over: Partial<Shot> = {}) =>
  ({
    id,
    userId: 'usr_1',
    coffeeId: 'cof_a',
    grinderId: null,
    machineId: machine.id,
    profileId: null,
    brewedAt: '2026-12-01T08:00:00Z',
    grindSetting: 10,
    doseG: 18,
    yieldG: 36,
    shotTimeS: 28,
    preInfusionS: null,
    brewTempC: 93,
    rating: null,
    tasteBalance: 0,
    flavourNotes: [],
    notes: null,
    ...over,
  }) as Shot;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// One server for the page: the shot list, single shots, a coffee's latest, and saving.
function serve({ list = [] as Shot[], byId = {} as Record<string, Shot> } = {}) {
  const posted: Record<string, unknown>[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(url, 'http://test');
    if (init?.method === 'POST' && pathname === '/api/shots') {
      const body = JSON.parse(String(init.body)) as Partial<Shot>;
      posted.push(body);
      const saved = shot(`sht_saved_${posted.length}`, body);
      return json(201, { shot: saved, suggestion: suggestNextShot(saved) });
    }
    if (pathname === '/api/coffees') return json(200, COFFEES);
    if (init?.method === 'PUT' && pathname.endsWith('/pour')) {
      const id = pathname.split('/')[3];
      return json(200, { ...shot(id, posted.at(-1)), ...JSON.parse(String(init.body)) });
    }
    if (pathname.startsWith('/api/shots/')) {
      const found = byId[pathname.slice('/api/shots/'.length)];
      return found ? json(200, found) : json(404, { error: 'Shot not found' });
    }
    if (pathname === '/api/shots') {
      const coffeeId = searchParams.get('coffeeId');
      const all = [...list, ...Object.values(byId)];
      return json(200, coffeeId ? all.filter((s) => s.coffeeId === coffeeId).slice(0, 1) : list);
    }
    return json(200, []);
  });
  vi.stubGlobal('fetch', fetch);
  return { fetch, posted };
}

const renderAt = (entry: string | { pathname: string; search?: string; state?: unknown }) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Link to="/log">Log shot tab</Link>
      <Routes>
        <Route path="/log" element={<LogShot />} />
      </Routes>
    </MemoryRouter>,
  );

const lastShot = () => screen.findByRole('complementary', { name: 'Your last shot' });

async function logIt(time = '27') {
  await userEvent.type(screen.getByLabelText('Shot time (s)'), time);
  const yieldInput = screen.getByLabelText('Yield (g)');
  if ((yieldInput as HTMLInputElement).value === '') await userEvent.type(yieldInput, '36');
  await userEvent.click(screen.getByRole('button', { name: 'Log shot' }));
  await screen.findByRole('heading', { level: 1, name: 'Shot logged' });
}

beforeEach(() => {
  clearCache();
  vi.stubGlobal('scrollTo', vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

const panel = () => screen.queryByRole('group', { name: 'Your scale' });

describe('Log a shot page', () => {
  it('offers no scale in a browser without Bluetooth', async () => {
    serve({ list: [shot('sht_1')] });
    renderAt('/log');
    await lastShot();
    expect(screen.queryByRole('button', { name: 'Connect scale' })).not.toBeInTheDocument();
    expect(panel()).not.toBeInTheDocument();
  });

  describe('with a scale', () => {
    // One for both tests: the app remembers the scale it connected to.
    let scale: ReturnType<typeof fakeScale>;
    beforeAll(() => {
      scale = fakeScale();
    });
    afterAll(() => scale.remove());

    it('fills in each shot’s own yield from one connection, and lets go on leaving', async () => {
      let now = 0;
      const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
      const pull = (yieldG: number) =>
        act(() => {
          const read = (grams: number) => {
            now += 100;
            scale.send(Math.round(grams * 10) / 10);
          };
          for (let i = 0; i < 40; i++) read(0);
          for (let i = 1; i <= 200; i++) read((yieldG * i) / 200);
          for (let i = 0; i < 30; i++) read(yieldG);
        });
      const { posted } = serve({ list: [shot('sht_1')] });
      const page = renderAt('/log');
      await lastShot();

      expect(hasUnsavedWork()).toBe(false);
      await userEvent.click(screen.getByRole('button', { name: 'Connect scale' }));
      await screen.findByRole('button', { name: 'BOOKOO_SC_U, connected' });
      // An update must not reload the page under a pour.
      expect(hasUnsavedWork()).toBe(true);
      pull(37.2);
      expect(screen.getByLabelText('Yield (g)')).toHaveValue('37.2');
      expect(panel()).toHaveTextContent('Got it. Now add your shot time.');
      await logIt();
      expect(posted[0]).toMatchObject({ yieldG: 37.2, shotTimeS: 27 });

      await userEvent.click(screen.getByRole('button', { name: 'Log the next shot' }));
      await waitFor(() => expect(screen.getByLabelText('Yield (g)')).toHaveValue(''));
      expect(panel()).toHaveTextContent('Ready when you are.');
      pull(34.8);
      expect(screen.getByLabelText('Yield (g)')).toHaveValue('34.8');

      page.unmount();
      expect(scale.gatt.connected).toBe(false);
      clock.mockRestore();
    });

    it('saves the pour it captured, whatever the scale does afterwards', async () => {
      // On from the other tests: a pour is known by when it began.
      let now = 1_000_000;
      const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
      const read = (count: number, gramsAt: (i: number) => number) =>
        act(() => {
          for (let i = 1; i <= count; i++) {
            now += 100;
            scale.send(Math.round(gramsAt(i) * 10) / 10);
          }
        });
      const { posted } = serve({ list: [shot('sht_1')] });
      const page = renderAt('/log');
      await lastShot();
      await userEvent.click(screen.getByRole('button', { name: 'Connect scale' }));
      await screen.findByRole('button', { name: 'BOOKOO_SC_U, connected' });
      read(40, () => 0);
      read(200, (i) => (36 * i) / 200);
      read(30, () => 36);

      const yieldInput = screen.getByLabelText('Yield (g)');
      await userEvent.clear(yieldInput);
      await userEvent.type(yieldInput, '36.5');
      await userEvent.click(screen.getByRole('button', { name: 'Tare' }));
      read(40, () => 0);
      act(() => scale.drop());
      await userEvent.click(screen.getByRole('button', { name: 'Reconnect scale' }));
      await screen.findByRole('button', { name: 'BOOKOO_SC_U, connected' });
      // Something else is poured onto it before the shot is logged.
      read(40, () => 0);
      read(200, (i) => (60 * i) / 200);
      read(30, () => 60);
      await logIt();

      expect(posted[0]).toMatchObject({ yieldG: 36.5, shotTimeS: 27 });
      const { curve } = posted[0] as { curve: { weightsG: number[] } };
      expect(curve.weightsG.at(-1)).toBe(36);
      page.unmount();
      clock.mockRestore();
    });
  });

  it('follows the latest shot of a bag that is still open', async () => {
    serve({
      list: [
        shot('sht_done', { coffeeId: 'cof_x', grindSetting: 3 }),
        shot('sht_open', { coffeeId: 'cof_b', grindSetting: 7 }),
      ],
    });
    renderAt('/log');
    expect(await lastShot()).toHaveTextContent('grind 7');
    expect(screen.getByText(/Following your last shot of Beta/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
  });

  it('repeats a shot that is older than the shot list', async () => {
    const { fetch } = serve({ list: [], byId: { sht_old: shot('sht_old', { grindSetting: 12 }) } });
    renderAt('/log?from=sht_old');
    expect(await lastShot()).toHaveTextContent('grind 12');
    expect(fetch).toHaveBeenCalledWith('/api/shots/sht_old', expect.anything());
  });

  it('says so when the shot to repeat is gone, and starts fresh', async () => {
    serve();
    renderAt('/log?from=sht_gone');
    expect(await screen.findByText(/Couldn't open the shot to repeat/)).toHaveTextContent(
      'Shot not found',
    );
    expect(screen.queryByRole('complementary', { name: 'Your last shot' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Log a shot' })).toBeInTheDocument();
  });

  it("follows a coffee's latest shot even past the shot list, and goes back to it", async () => {
    serve({ list: [], byId: { sht_a: shot('sht_a', { grindSetting: 9 }) } });
    renderAt('/log?coffee=cof_a');
    expect(await lastShot()).toHaveTextContent('grind 9');
    expect(screen.getByRole('link', { name: 'Alpha' })).toHaveAttribute('href', '/coffees/cof_a');
  });

  it('goes back to the shot log when it was opened from there', async () => {
    serve();
    renderAt({ pathname: '/log', state: { back: '/shots' } });
    expect(await screen.findByRole('link', { name: 'Shot log' })).toHaveAttribute('href', '/shots');
  });

  it('goes back to the shot log as it was filtered', async () => {
    serve();
    renderAt({ pathname: '/log', state: { back: '/shots?coffee=cof_a' } });
    expect(await screen.findByRole('link', { name: 'Shot log' })).toHaveAttribute(
      'href',
      '/shots?coffee=cof_a',
    );
  });

  it('takes no path but the shot log from link state', async () => {
    serve();
    renderAt({ pathname: '/log', state: { back: '/shotsevil' } });
    expect(await screen.findByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
  });

  it('keeps the next shot on the coffee that was actually brewed', async () => {
    const { posted } = serve({ list: [], byId: { sht_a: shot('sht_a') } });
    renderAt('/log?coffee=cof_a');
    await lastShot();
    fireEvent.change(screen.getByLabelText('Coffee'), { target: { value: 'cof_b' } });
    await logIt();
    expect(posted[0]).toMatchObject({ coffeeId: 'cof_b' });

    await userEvent.click(screen.getByRole('button', { name: 'Log the next shot' }));
    expect(screen.getByLabelText('Coffee')).toHaveValue('cof_b');
    expect(screen.getByText(/Following your last shot of Beta/)).toBeInTheDocument();
  });

  it('opens the next shot when the Log shot tab is tapped after a save', async () => {
    serve({ list: [shot('sht_a', { grindSetting: 9 })] });
    renderAt('/log');
    await lastShot();
    await logIt();

    await userEvent.click(screen.getByRole('link', { name: 'Log shot tab' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Log a shot' })).toBeInTheDocument();
    expect(screen.getByLabelText('Shot time (s)')).toHaveValue('');
    expect(await lastShot()).toHaveTextContent('27 s');
  });

  it('says there is nothing to change when the coach says hold', async () => {
    serve({ list: [shot('sht_a')] });
    renderAt('/log');
    await lastShot();
    await logIt('28');
    expect(screen.getByText('Nothing to change this time.')).toBeInTheDocument();
    expect(screen.queryByText('Here is the one thing to change.')).toBeNull();
  });

  it('goes back to the top for the coach, and again for the next shot', async () => {
    serve({ list: [shot('sht_a')] });
    renderAt('/log');
    await lastShot();
    await logIt('28');
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith({ top: 0 }));
    vi.mocked(window.scrollTo).mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Log the next shot' }));
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith({ top: 0 }));
  });

  it('holds back an update while the coach is showing', async () => {
    serve({ list: [shot('sht_open')] });
    const { unmount } = renderAt('/log');
    await lastShot();
    await logIt();
    await waitFor(() => expect(screen.queryByLabelText('Shot time (s)')).not.toBeInTheDocument());
    expect(hasUnsavedWork()).toBe(true);
    unmount();
    expect(hasUnsavedWork()).toBe(false);
  });

  it('adds the pour right after logging, beside the coach', async () => {
    const { fetch } = serve({ list: [shot('sht_a')] });
    renderAt('/log');
    await lastShot();
    await logIt('28');
    await userEvent.click(screen.getByRole('button', { name: 'Add your pour' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cappuccino' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save pour' }));

    const coach = await screen.findByRole('region', { name: 'What to change next' });
    expect(await within(coach).findByText('Cappuccino')).toBeInTheDocument();
    expect(within(coach).getByRole('button', { name: 'Edit the pour' })).toBeInTheDocument();
    expect(
      fetch.mock.calls.some(
        ([url, init]) =>
          url === '/api/shots/sht_saved_1/pour' && (init as RequestInit).method === 'PUT',
      ),
    ).toBe(true);
  });

  it('names the one thing to change when the coach suggests a move', async () => {
    serve({ list: [shot('sht_a')] });
    renderAt('/log');
    await lastShot();
    await logIt('18');
    expect(screen.getByText('Here is the one thing to change.')).toBeInTheDocument();
  });

  it('asks for the yield again on the next shot, showing the last one', async () => {
    serve({ list: [shot('sht_a')] });
    renderAt('/log');
    await lastShot();
    await userEvent.type(screen.getByLabelText('Yield (g)'), '41');
    await logIt();

    await userEvent.click(screen.getByRole('button', { name: 'Log the next shot' }));
    expect(screen.getByLabelText('Yield (g)')).toHaveValue('');
    expect(screen.getByText(/What landed in the cup/)).toHaveTextContent('last 41');
  });

  it('asks for the yield again when logging another like a past shot', async () => {
    serve({ list: [], byId: { sht_old: shot('sht_old', { yieldG: 42 }) } });
    renderAt('/log?from=sht_old');
    await lastShot();
    expect(screen.getByLabelText('Yield (g)')).toHaveValue('');
    expect(screen.getByText(/What landed in the cup/)).toHaveTextContent('last 42');
  });
});
