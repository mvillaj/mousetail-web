import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILT_IN_MACHINES, type Coffee, type Grinder, type Shot } from '@brewlab/shared';
import { LOADING_DELAY_MS } from '../../hooks/useDelayPassed';
import { clearCache, prefetch } from '../../lib/api';
import { shotRequest } from '../shotRequests';
import { ToastProvider } from '../../components/Toast';
import ShotDetail from '../ShotDetail';
import EditShot from '../EditShot';

const noFreezer: Coffee['freezer'] = [];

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
// The canvas work needs a real browser; here a photo comes out as it went in.
vi.mock('../../lib/photo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/photo')>()),
  preparePhoto: async (file: Blob) => new Blob([file], { type: 'image/webp' }),
  prepareCropPreview: async (file: Blob) => ({
    preview: new Blob([file], { type: 'image/webp' }),
    width: 1600,
    height: 1200,
  }),
}));

vi.mock('../../lib/auth', () => ({ useAuth: () => ({ user: { tempUnit: 'F' } }) }));
vi.mock('../../lib/machines', () => ({
  useMachines: () => ({ machines: [machine], active: machine }),
}));

const GRINDER = {
  id: 'grd_1',
  name: 'Opus',
  scale: { kind: 'clicks', min: 0, max: 40, step: 1, unitLabel: 'clicks' },
  calibration: { umPerUnit: 25, interceptUm: 150, source: 'estimated' },
  isDefault: true,
} as Grinder;

const SHOT = {
  id: 'sht_1',
  userId: 'usr_1',
  coffeeId: 'cof_a',
  coffeeName: 'Alpha',
  grinderId: 'grd_1',
  grinderName: 'Opus',
  machineId: machine.id,
  machineName: machine.name,
  profileId: null,
  profileName: null,
  brewedAt: '2026-12-01T08:00:00Z',
  grindSetting: 10,
  grindMicrons: 400,
  doseG: 18,
  yieldG: 36,
  shotTimeS: 19,
  preInfusionS: null,
  brewTempC: 93,
  peakPressureBar: null,
  basket: '18 g VST',
  wdt: false,
  rating: 3,
  tasteBalance: -1,
  flavourNotes: ['peach', 'jasmine'],
  notes: 'Ran fast.',
} as Shot;

const json = (status: number, body: unknown) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function serve(shot: Shot | null = SHOT) {
  const writes: { method: string; body: unknown }[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const { pathname } = new URL(url, 'http://test');
    const method = init?.method ?? 'GET';
    if (pathname === '/api/shots/sht_1') {
      if (method === 'DELETE') {
        writes.push({ method, body: null });
        return json(204, null);
      }
      if (method === 'PUT') {
        const body = JSON.parse(String(init?.body)) as Partial<Shot>;
        writes.push({ method, body });
        return json(200, { ...SHOT, ...body });
      }
      return shot ? json(200, shot) : json(404, { error: 'Shot not found' });
    }
    if (pathname === '/api/shots/sht_1/pour') {
      const body = JSON.parse(String(init?.body)) as Partial<Shot>;
      writes.push({ method, body });
      return json(200, { ...SHOT, ...body });
    }
    if (pathname === '/api/coffees')
      return json(200, [
        { id: 'cof_a', name: 'Alpha', roaster: 'Sey', freezer: noFreezer } as Coffee,
      ]);
    if (pathname === '/api/grinders') return json(200, [GRINDER]);
    return json(200, []);
  });
  vi.stubGlobal('fetch', fetch);
  return { writes };
}

// Stands in for the browser's Back button.
function HistoryBack() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>History back</button>;
}

const renderAt = (entry: string | { pathname: string; state?: unknown }) =>
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/shots', entry]} initialIndex={1}>
        <HistoryBack />
        <Routes>
          <Route path="/shots" element={<h1>Shot log</h1>} />
          <Route path="/shots/:id" element={<ShotDetail />} />
          <Route path="/shots/:id/edit" element={<EditShot />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );

beforeEach(() => {
  clearCache();
  vi.stubGlobal('scrollTo', vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

describe('Shot page', () => {
  it('shows the pull, what it tasted of, and what the coach said about it', async () => {
    serve();
    renderAt('/shots/sht_1');
    expect(await screen.findByRole('heading', { level: 1, name: 'Alpha' })).toBeInTheDocument();
    const shot = screen.getByRole('region', { name: 'The shot' });
    expect(shot).toHaveTextContent('19s');
    expect(shot).toHaveTextContent('18 → 36g');
    expect(shot).toHaveTextContent('1:2');
    expect(shot).toHaveTextContent('400 µm');
    expect(shot).toHaveTextContent('Tasted of peach and jasmine.');
    expect(shot).toHaveTextContent('18 g VST');
    // The coach waits for the coffee's other shots, so its line lands a request later.
    await waitFor(() =>
      expect(screen.getByRole('region', { name: 'What the coach said' })).toHaveTextContent(
        /the coach said grind \d+ steps? finer/,
      ),
    );
    expect(screen.getByRole('link', { name: 'Log another like this' })).toHaveAttribute(
      'href',
      '/log?from=sht_1',
    );
  });

  describe('weighed by a scale', () => {
    const curve = {
      stepS: 0.25,
      pourS: 20,
      weightsG: Array.from({ length: 89 }, (_, i) => Math.min(36, i * 0.45)),
      plan: {
        stages: [
          {
            id: 's',
            kind: 'infusion' as const,
            durationS: 40,
            pressureBar: 9,
            endPressureBar: 9,
            flowLimitMlS: 4,
          },
        ],
      },
    };
    const card = () => screen.findByRole('region', { name: 'Extraction' });
    const plan = (name = 'Planned pressure: peak 9 bar') => screen.queryByRole('img', { name });
    const openPlan = async () =>
      userEvent.click(
        within(await card()).getByText('Planned pressure', { selector: 'summary *' }),
      );

    it('draws the weight and flow as one graph, under what they came to', async () => {
      serve({ ...SHOT, shotTimeS: 28, curve });
      renderAt('/shots/sht_1');
      const scale = within(await card());
      expect(
        scale.getByRole('img', { name: 'Weight: 36 g, Flow: peak 1.8 g/s' }),
      ).toBeInTheDocument();
      const figure = (term: string) => scale.getByText(term).closest('div');
      expect(figure('Final yield')).toHaveTextContent('36g');
      expect(figure('Peak flow')).toHaveTextContent('1.8g/s');
      expect(figure('Pour time')).toHaveTextContent('20s');
      expect(await card()).toHaveTextContent(
        'about when the pour began, 8 s in. Estimated from your 28 s shot time minus 20 s of pour.',
      );
      // The machine's time keeps its own name, apart from the pour's.
      const sheet = within(screen.getByRole('region', { name: 'The shot' }));
      expect(sheet.getByText('Shot time').closest('div')).toHaveTextContent('28s');
    });

    it('folds the planned pressure away, and says it was not measured', async () => {
      serve({ ...SHOT, shotTimeS: 28, curve });
      renderAt('/shots/sht_1');
      const fold = (await card()).querySelector('details');
      expect(fold).not.toHaveAttribute('open');
      await openPlan();
      expect(fold).toHaveAttribute('open');
      expect(plan()).toBeInTheDocument();
      expect(fold).toHaveTextContent(
        'Pressure is based on your brew profile, not measured by the machine.',
      );
    });

    const pointAt = (name: RegExp, clientX: number) => {
      const plot = screen.getByRole('img', { name }).parentElement;
      if (!plot) throw new Error('No plot');
      plot.getBoundingClientRect = () => new DOMRect(0, 0, 300, 80);
      fireEvent.pointerMove(plot, { clientX });
      return plot;
    };

    it('reads every line where either graph is pointed at', async () => {
      serve({ ...SHOT, shotTimeS: 28, curve });
      renderAt('/shots/sht_1');
      await card();
      await openPlan();
      // 30 s across: the last drips land 2 s after the stop.
      const plot = pointAt(/^Weight/, 180);
      expect(await card()).toHaveTextContent('Weight 18 g');
      expect(await card()).toHaveTextContent('Flow 1.8 g/s');
      expect(await card()).toHaveTextContent('Planned pressure 9 bar');
      // Before the pour there is only pressure.
      pointAt(/^Planned pressure/, 40);
      expect(await card()).toHaveTextContent('Weight —');
      expect(await card()).toHaveTextContent('Planned pressure 9 bar');
      fireEvent.pointerLeave(plot);
      expect(await card()).not.toHaveTextContent('Weight —');
    });

    it('claims no pour start when the times match but for rounding', async () => {
      serve({ ...SHOT, shotTimeS: 19.5, curve });
      renderAt('/shots/sht_1');
      expect(await card()).toHaveTextContent('too close to estimate when the pour began');
      expect(await card()).not.toHaveTextContent('Estimated from');
    });

    it('keeps the planned pressure on its own clock when the time is shorter than the pour', async () => {
      serve({ ...SHOT, shotTimeS: 15, curve });
      renderAt('/shots/sht_1');
      expect(await card()).toHaveTextContent('15 s shot time is shorter than the 20 s of pour');
      await openPlan();
      expect(plan()).toBeInTheDocument();
      expect(await card()).toHaveTextContent('timed from the start of the profile');
      pointAt(/^Weight/, 150);
      expect(await card()).toHaveTextContent('Planned pressure bar');
    });

    it('has no planned pressure without a profile', async () => {
      serve({ ...SHOT, shotTimeS: 28, curve: { ...curve, plan: null } });
      renderAt('/shots/sht_1');
      expect(await card()).not.toHaveTextContent('Planned pressure');
    });

    it('is not shown for a shot without a scale', async () => {
      serve({ ...SHOT, curve: null });
      renderAt('/shots/sht_1');
      await screen.findByRole('region', { name: 'The shot' });
      expect(screen.queryByRole('region', { name: 'Extraction' })).not.toBeInTheDocument();
    });
  });

  it('edits from its menu, then returns to the shot without stacking a second copy', async () => {
    serve();
    renderAt('/shots/sht_1');
    await userEvent.click(await screen.findByRole('button', { name: 'More for this shot' }));
    const edit = screen.getByRole('menuitem', { name: 'Edit shot' });
    // A link, so it opens in a new tab too.
    expect(edit).toHaveAttribute('href', '/shots/sht_1/edit');
    await userEvent.click(edit);
    await userEvent.click(await screen.findByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Alpha' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'History back' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Shot log' })).toBeInTheDocument();
  });

  it('draws the saved shot and has the log ready, filter and all, after an edit', async () => {
    serve();
    renderAt({ pathname: '/shots/sht_1', state: { back: '/shots?coffee=cof_a' } });
    await userEvent.click(await screen.findByRole('button', { name: 'More for this shot' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit shot' }));
    const time = await screen.findByLabelText('Shot time (s)');
    await userEvent.clear(time);
    await userEvent.type(time, '27');
    vi.mocked(globalThis.fetch).mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(screen.getByRole('region', { name: 'The shot' })).toHaveTextContent('27s'),
    );
    const asked = vi.mocked(globalThis.fetch).mock.calls.map(([url]) => url);
    expect(asked).toEqual(
      expect.arrayContaining([
        '/api/shots?coffeeId=cof_a&limit=200',
        '/api/coffees',
        '/api/shots/meta/stats',
      ]),
    );
  });

  it('deletes only after asking, then returns to the shot log', async () => {
    const { writes } = serve();
    renderAt('/shots/sht_1');
    const openDelete = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'More for this shot' }));
      await userEvent.click(screen.getByRole('menuitem', { name: 'Delete shot' }));
    };
    await openDelete();
    expect(screen.getByRole('dialog', { name: 'Delete this shot?' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(writes).toEqual([]);

    await openDelete();
    await userEvent.click(screen.getByRole('button', { name: 'Delete shot' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Shot log' })).toBeInTheDocument();
    expect(writes).toEqual([{ method: 'DELETE', body: null }]);
  });

  it('has the log loaded before it opens on it after a delete', async () => {
    serve();
    const answer = vi.mocked(globalThis.fetch).getMockImplementation();
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/shots?coffeeId=cof_a&limit=200') await held;
      return answer?.(url, init) ?? json(500, null);
    });
    vi.stubGlobal('fetch', fetch);
    renderAt({ pathname: '/shots/sht_1', state: { back: '/shots?coffee=cof_a' } });
    await userEvent.click(await screen.findByRole('button', { name: 'More for this shot' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete shot' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete shot' }));

    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/api/shots?coffeeId=cof_a&limit=200', expect.anything()),
    );
    expect(screen.getByRole('button', { name: 'Deleting…' })).toBeDisabled();
    release();
    expect(await screen.findByRole('heading', { level: 1, name: 'Shot log' })).toBeInTheDocument();
  });

  it('opens the log after a delete even when the log never answers', async () => {
    serve();
    const answer = vi.mocked(globalThis.fetch).getMockImplementation();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) =>
        url === '/api/shots?limit=200'
          ? new Promise<Response>(() => {})
          : (answer?.(url, init) ?? json(500, null)),
      ),
    );
    renderAt('/shots/sht_1');
    await userEvent.click(await screen.findByRole('button', { name: 'More for this shot' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete shot' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete shot' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Shot log' }, { timeout: 3000 }),
    ).toBeInTheDocument();
  });

  it('goes back to the shot log as it was filtered', async () => {
    serve();
    renderAt({ pathname: '/shots/sht_1', state: { back: '/shots?coffee=cof_a' } });
    expect(await screen.findByRole('link', { name: 'Shot log' })).toHaveAttribute(
      'href',
      '/shots?coffee=cof_a',
    );
    expect(screen.getByRole('link', { name: 'Log another like this' })).toHaveAttribute(
      'href',
      '/log?from=sht_1',
    );
  });

  it('says so when the shot is not there', async () => {
    serve(null);
    renderAt('/shots/sht_1');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Shot not found' }),
    ).toBeInTheDocument();
  });
});

describe('Shot page: loading', () => {
  afterEach(() => vi.useRealTimers());

  it('holds a page-shaped placeholder back, then shows it while the shot is still coming', () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
    const { container } = renderAt('/shots/sht_1');
    expect(screen.queryByText('Loading shot')).toBeNull();
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByText('Loading shot')).toBeInTheDocument();
    expect(container.querySelector('.shot-skeleton-cup')).toBeInTheDocument();
    // Everything the page always has, so nothing moves when the shot lands.
    for (const part of ['.shot-head .bag-head-row', '.shot-readout', '.shot-recipe', '.shot-coach'])
      expect(container.querySelector(part)).toBeInTheDocument();
    // The way back works while it loads.
    expect(screen.getByRole('link', { name: 'Shot log' })).toBeInTheDocument();
  });

  it('draws the shot at once when the log loaded it ahead', async () => {
    serve();
    prefetch([shotRequest('sht_1')]);
    // Let the answer land, as it does while the row's click becomes a navigation.
    await new Promise((r) => setTimeout(r, 0));
    renderAt('/shots/sht_1');
    expect(screen.getByRole('heading', { level: 1, name: 'Alpha' })).toBeInTheDocument();
    expect(screen.queryByText('Loading shot')).toBeNull();
  });
});

describe('Edit shot page', () => {
  it('opens with everything the shot says and saves it in place', async () => {
    const { writes } = serve();
    renderAt({ pathname: '/shots/sht_1/edit' });
    const time = await screen.findByLabelText('Shot time (s)');
    expect(time).toHaveValue('19');
    expect(screen.getByLabelText('Yield (g)')).toHaveValue('36');
    expect(screen.getByRole('radio', { name: 'A bit sour' })).toBeChecked();

    await userEvent.clear(time);
    await userEvent.type(time, '27');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Alpha' })).toBeInTheDocument();
    expect(writes).toHaveLength(1);
    expect(writes[0].method).toBe('PUT');
    expect(writes[0].body).toMatchObject({
      shotTimeS: 27,
      yieldG: 36,
      tasteBalance: -1,
      rating: 3,
      notes: 'Ran fast.',
      flavourNotes: ['peach', 'jasmine'],
      // Not on the form, so carried through rather than reset.
      basket: '18 g VST',
      wdt: false,
    });
    expect(writes[0].body).not.toHaveProperty('brewedAt');
  });

  it('leaves what a shot never had empty, rather than filling in the defaults', async () => {
    const bare = {
      ...SHOT,
      coffeeId: null,
      coffeeName: null,
      grinderId: null,
      grinderName: null,
      grindMicrons: null,
      machineId: null,
      machineName: null,
      brewTempC: null,
    } as Shot;
    const { writes } = serve(bare);
    renderAt({ pathname: '/shots/sht_1/edit' });
    // No grinder stays no grinder; the default one is not attached.
    expect(await screen.findByRole('combobox', { name: 'Grinder' })).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await screen.findByRole('heading', { level: 1, name: 'Shot' });
    expect(writes[0].body).toMatchObject({
      coffeeId: null,
      grinderId: null,
      machineId: null,
      brewTempC: null,
      grindSetting: 10,
    });
  });
});

describe('Shot page: the pour', () => {
  it('shows the photo of the cup with its drink and pattern', async () => {
    serve({
      ...SHOT,
      milkDrink: 'flat-white',
      latteArt: 'tulip',
      photoUrl: '/api/photos/p1',
    });
    renderAt('/shots/sht_1');
    const cup = await screen.findByRole('img', { name: 'The cup: flat white · tulip' });
    expect(cup).toHaveAttribute('src', '/api/photos/p1');
    expect(screen.getByRole('region', { name: 'The shot' })).toHaveTextContent(
      'Flat white · tulip',
    );
    expect(screen.queryByRole('button', { name: 'Add your pour' })).not.toBeInTheDocument();
  });

  it('holds the photo of the cup back until it loads, so it fades in rather than pops', async () => {
    serve({ ...SHOT, milkDrink: null, latteArt: null, photoUrl: '/api/photos/p1' });
    renderAt('/shots/sht_1');
    const cup = await screen.findByRole('img', { name: 'The cup' });
    expect(cup).toHaveAttribute('data-pending');
    fireEvent.load(cup);
    expect(cup).not.toHaveAttribute('data-pending');
  });

  it('asks for the drink when only a photo was added', async () => {
    serve({ ...SHOT, milkDrink: null, latteArt: null, photoUrl: '/api/photos/p1' });
    renderAt('/shots/sht_1');
    expect(await screen.findByRole('img', { name: 'The cup' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add the drink' }));
    expect(screen.getByRole('dialog', { name: 'Edit the pour' })).toBeInTheDocument();
  });

  it('adds a drink and pattern from the shot page', async () => {
    const { writes } = serve();
    renderAt('/shots/sht_1');
    await userEvent.click(await screen.findByRole('button', { name: 'Add your pour' }));
    const sheet = screen.getByRole('dialog', { name: 'Add your pour' });
    expect(within(sheet).queryByRole('group', { name: 'Pattern' })).not.toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Cortado' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Heart' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save pour' }));

    expect(await screen.findByText('Cortado · heart')).toBeInTheDocument();
    expect(writes).toEqual([{ method: 'PUT', body: { milkDrink: 'cortado', latteArt: 'heart' } }]);
  });

  it('keeps its title while the photo uploads after the drink has saved', async () => {
    serve();
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:preview', revokeObjectURL: () => {} }),
    );
    const answer = vi.mocked(globalThis.fetch).getMockImplementation();
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/photo')) {
          await held;
          return json(200, { ...SHOT, milkDrink: 'latte', photoUrl: '/api/photos/p1' });
        }
        return answer?.(url, init) ?? json(500, null);
      }),
    );
    renderAt('/shots/sht_1');
    await userEvent.click(await screen.findByRole('button', { name: 'Add your pour' }));
    const sheet = screen.getByRole('dialog', { name: 'Add your pour' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Latte' }));
    await userEvent.upload(
      within(sheet).getByTestId('pour-photo-input'),
      new File(['jpeg bytes'], 'cup.jpg', { type: 'image/jpeg' }),
    );
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save pour' }));

    // The drink has landed on the page; the sheet is still the one that was opened.
    expect(
      await screen.findByText('Latte', { selector: '.shot-pour-caption' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Add your pour' })).toBeInTheDocument();
    release();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('has the log ready when the drink saved but its photo did not', async () => {
    serve();
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:preview', revokeObjectURL: () => {} }),
    );
    const answer = vi.mocked(globalThis.fetch).getMockImplementation();
    const fetch = vi.fn(async (url: string, init?: RequestInit) =>
      url.endsWith('/photo')
        ? json(500, { error: 'Upload fell over' })
        : (answer?.(url, init) ?? json(500, null)),
    );
    vi.stubGlobal('fetch', fetch);
    renderAt('/shots/sht_1');
    await userEvent.click(await screen.findByRole('button', { name: 'Add your pour' }));
    const sheet = screen.getByRole('dialog', { name: 'Add your pour' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Latte' }));
    await userEvent.upload(
      within(sheet).getByTestId('pour-photo-input'),
      new File(['jpeg bytes'], 'cup.jpg', { type: 'image/jpeg' }),
    );
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save pour' }));
    expect(await within(sheet).findByText(/Upload fell over/)).toBeInTheDocument();

    // The failed upload forgets every answer as well, so the log MUST be asked for after it.
    await waitFor(() => {
      const asked = fetch.mock.calls.map(([url]) => url);
      expect(asked.lastIndexOf('/api/shots?limit=200')).toBeGreaterThan(
        asked.indexOf('/api/shots/sht_1/photo'),
      );
    });
  });

  it('stays open while the pour saves, so a failure is never hidden', async () => {
    serve();
    const answer = vi.mocked(globalThis.fetch).getMockImplementation();
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/pour')) await held;
        return answer?.(url, init) ?? json(500, null);
      }),
    );
    renderAt('/shots/sht_1');
    await userEvent.click(await screen.findByRole('button', { name: 'Add your pour' }));
    const sheet = screen.getByRole('dialog', { name: 'Add your pour' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Latte' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save pour' }));

    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Add your pour' })).toBeInTheDocument();

    release();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('Latte')).toBeInTheDocument();
  });
});
