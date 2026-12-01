import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FELLOW_SESSION_EXPIRED,
  STOCK_PROFILES,
  roundF,
  totalDurationS,
  yieldG,
  type BrewProfileRecord,
} from '@brewlab/shared';
import ProfileEditor from '../ProfileEditor';
import { ToastProvider } from '../../components/Toast';

const record = (id: string, stock: string): BrewProfileRecord => {
  const s = STOCK_PROFILES.find((p) => p.name === stock)!;
  return {
    id,
    userId: 'usr_1',
    name: s.name,
    description: s.description,
    isPublic: false,
    profile: { ...s, id },
    syncState: 'local',
    fellowProfileId: null,
    lastPushedAt: null,
    origin: 'local',
    sourceDeviceId: null,
    createdAt: '2026-10-01T00:00:00.000Z',
  } as BrewProfileRecord;
};

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

/** Each profile answers only when its test says so. */
function stubProfiles() {
  const pending = new Map<string, (r: Response) => void>();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const m = /^\/api\/profiles\/(.+)$/.exec(url);
      if (m) return new Promise<Response>((r) => pending.set(m[1], r));
      return json(200, { optedIn: false });
    }),
  );
  return async (id: string, body: BrewProfileRecord) => {
    await vi.waitFor(() => expect(pending.has(id)).toBe(true));
    await act(async () => pending.get(id)!(json(200, body)));
  };
}

let go: (path: string) => void = () => {};
function Driver() {
  const navigate = useNavigate();
  useEffect(() => {
    go = navigate;
  }, [navigate]);
  return null;
}

const renderAt = (path: string) =>
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <Driver />
        <Routes>
          <Route path="/profiles/:id" element={<ProfileEditor />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Profile editor loading', () => {
  it('shows nothing of the blank template while a saved profile loads', async () => {
    const answer = stubProfiles();
    renderAt('/profiles/prf_lever');

    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();

    await answer('prf_lever', record('prf_lever', 'Lever'));
    expect(screen.getByRole('heading', { level: 1, name: 'Lever' })).toBeInTheDocument();
  });

  it('drops the last profile at once when switching to another', async () => {
    const answer = stubProfiles();
    renderAt('/profiles/prf_lever');
    await answer('prf_lever', record('prf_lever', 'Lever'));

    act(() => go('/profiles/prf_classic'));
    expect(screen.queryByRole('heading', { level: 1, name: 'Lever' })).not.toBeInTheDocument();

    await answer('prf_classic', record('prf_classic', 'Classic 9 Bar'));
    expect(screen.getByRole('heading', { level: 1, name: 'Classic 9 Bar' })).toBeInTheDocument();
  });
});

describe('Profile editor with a suggested draft', () => {
  it('shows the draft under its name and explains it above the curve', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(200, { optedIn: false })),
    );
    const lever = STOCK_PROFILES.find((p) => p.name === 'Lever')!;
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/profiles/new',
            state: {
              draft: { ...lever, id: 'suggested', name: 'Hi-Fi Espresso · Stepped down' },
              rationale: 'Soft and dark, so cooler and shorter.',
              coffeeName: 'Hi-Fi Espresso',
            },
          },
        ]}
      >
        <Routes>
          <Route path="/profiles/new" element={<ProfileEditor />} />
        </Routes>
      </MemoryRouter>,
      { wrapper: ToastProvider },
    );

    const note = await screen.findByRole('region', { name: 'For Hi-Fi Espresso' });
    expect(note).toHaveTextContent('Soft and dark, so cooler and shorter.');
    expect(note).toHaveTextContent('Nothing is saved yet');
    expect(screen.getByLabelText('Name')).toHaveValue('Hi-Fi Espresso · Stepped down');

    // The numbers as suggested sit beside the reasoning.
    const numbers = within(note).getByLabelText('As suggested');
    expect(numbers).toHaveTextContent(`${roundF(lever.brewTempC)}°F`);
    expect(numbers).toHaveTextContent(`1:${lever.ratio.toFixed(1)}${yieldG(lever)} g out`);
    expect(numbers).toHaveTextContent(`${totalDurationS(lever)}s`);
  });
});

describe('Sending to Fellow', () => {
  it("shows Fellow's reason, but not its raw JSON, when it refuses the profile", async () => {
    const rejected = {
      ok: false,
      message: 'Fellow rejected the profile (400): temperature must not be greater than 94',
      error: 'Fellow rejected the profile (400): temperature must not be greater than 94',
      raw: { statusCode: 400, message: ['temperature must not be greater than 94'] },
      warnings: [],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/fellow/status') return json(200, { optedIn: true });
        if (url === '/api/fellow/push/prf_lever') return json(424, rejected);
        return json(200, record('prf_lever', 'Lever'));
      }),
    );
    renderAt('/profiles/prf_lever');

    const send = await screen.findByRole('button', { name: 'Send to Fellow' });
    await act(async () => send.click());

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Fellow said no')).toBeInTheDocument();
    expect(within(dialog).getByText(rejected.message)).toBeInTheDocument();
    expect(within(dialog).queryByText(/"statusCode"/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/raw response/i)).not.toBeInTheDocument();
  });

  it('offers the way back to the Fellow page when the sign-in has expired', async () => {
    const expired = {
      ok: false,
      message:
        'Your Fellow sign-in has expired. Enter your Fellow password on the Fellow page to reconnect.',
      error: 'Your Fellow sign-in has expired.',
      code: FELLOW_SESSION_EXPIRED,
      warnings: [],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/fellow/status') return json(200, { optedIn: true });
        if (url === '/api/fellow/push/prf_lever') return json(424, expired);
        return json(200, record('prf_lever', 'Lever'));
      }),
    );
    renderAt('/profiles/prf_lever');

    const send = await screen.findByRole('button', { name: 'Send to Fellow' });
    await act(async () => send.click());

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('link', { name: /sign in to fellow again/i })).toHaveAttribute(
      'href',
      '/fellow',
    );
  });
});

describe('Profile editor ratio', () => {
  it('runs 1:1 to 1:5 in the half steps the Fellow app offers', async () => {
    const answer = stubProfiles();
    renderAt('/profiles/prf_lever');
    await answer('prf_lever', record('prf_lever', 'Lever'));
    const ratio = await screen.findByLabelText('Ratio (1:x)');
    expect(ratio).toHaveAttribute('min', '1');
    expect(ratio).toHaveAttribute('max', '5');
    expect(ratio).toHaveAttribute('step', '0.5');
  });
});

describe('Profile editor number fields', () => {
  it('lets the dose be cleared and retyped, and the yield follows', async () => {
    const answer = stubProfiles();
    renderAt('/profiles/prf_lever');
    await answer('prf_lever', record('prf_lever', 'Lever'));
    const dose = await screen.findByLabelText('Dose (g)');
    await userEvent.clear(dose);
    await userEvent.type(dose, '20');
    expect(dose).toHaveValue(20);
    const ratio = screen.getByLabelText('Ratio (1:x)') as HTMLInputElement;
    const expected = Math.round(20 * Number(ratio.value) * 10) / 10;
    expect(screen.getByText(`Yield ${expected} g`)).toBeInTheDocument();
  });
});

describe('Profile editor limits', () => {
  it('says so when a typed temperature is pulled back into range', async () => {
    const answer = stubProfiles();
    renderAt('/profiles/prf_lever');
    await answer('prf_lever', record('prf_lever', 'Lever'));
    const temp = await screen.findByLabelText('Temp (°F)');
    await userEvent.clear(temp);
    await userEvent.type(temp, '93');
    await userEvent.tab();
    expect(temp).toHaveValue(122);
    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent('Temp set to 122 °F');
    expect(toast).toHaveTextContent(
      '93 °F is past what the ES1 takes. Temperatures here are in Fahrenheit.',
    );
  });
});

describe('Profile editor steps', () => {
  it('says so when a typed ratio is rounded to the half steps the ES1 offers', async () => {
    const answer = stubProfiles();
    renderAt('/profiles/prf_lever');
    await answer('prf_lever', record('prf_lever', 'Lever'));
    const ratio = await screen.findByLabelText('Ratio (1:x)');
    await userEvent.clear(ratio);
    await userEvent.type(ratio, '2.3');
    await userEvent.tab();
    expect(ratio).toHaveValue(2.5);
    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent('Ratio set to 1:2.5');
    expect(toast).toHaveTextContent('1:2.3 falls between the steps the ES1 offers.');
  });

  it('puts rounding a temperature down to whole degrees F, not to the machine', async () => {
    const answer = stubProfiles();
    renderAt('/profiles/prf_lever');
    await answer('prf_lever', record('prf_lever', 'Lever'));
    const temp = await screen.findByLabelText('Temp (°F)');
    await userEvent.clear(temp);
    await userEvent.type(temp, '199.4');
    await userEvent.tab();
    expect(temp).toHaveValue(199);
    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent('Temp set to 199 °F');
    expect(toast).toHaveTextContent('Temperatures here are set in whole degrees Fahrenheit.');
    expect(toast).not.toHaveTextContent('ES1');
  });

  it('takes a dose of 6 to 30 g, as the Fellow app does', async () => {
    const answer = stubProfiles();
    renderAt('/profiles/prf_lever');
    await answer('prf_lever', record('prf_lever', 'Lever'));
    const dose = await screen.findByLabelText('Dose (g)');
    expect(dose).toHaveAttribute('min', '6');
    expect(dose).toHaveAttribute('max', '30');
    expect(dose).toHaveAttribute('step', '0.1');
  });
});

describe('Profile editor step times', () => {
  it('lets infusion and ramp-down steps run to 120 s, as the Fellow app does', async () => {
    const answer = stubProfiles();
    renderAt('/profiles/prf_light');
    await answer('prf_light', record('prf_light', 'Light Roast'));
    const seconds = await screen.findAllByLabelText('Seconds');
    // Pre-infusion, the one infusion step, then the ramp-down.
    expect(seconds).toHaveLength(3);
    for (const input of seconds) expect(input).toHaveAttribute('max', '120');

    const ramp = seconds[2];
    await userEvent.clear(ramp);
    await userEvent.type(ramp, '90');
    await userEvent.tab();
    expect(ramp).toHaveValue(90);
    expect(screen.queryByText(/Ramp-down time set to/)).not.toBeInTheDocument();
  });
});

describe('Profile editor transitions', () => {
  it('reads a profile saved without one as smooth, and saves the one picked', async () => {
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/fellow/status') return json(200, { optedIn: false });
      if (init?.method === 'PATCH') return json(200, {});
      return json(200, record('prf_lever', 'Lever'));
    });
    vi.stubGlobal('fetch', fetch);
    renderAt('/profiles/prf_lever');

    const group = await screen.findByRole('group', { name: 'Transitions' });
    const smooth = within(group).getByRole('button', { name: 'Smooth' });
    const fast = within(group).getByRole('button', { name: 'Fast' });
    expect(smooth).toHaveAttribute('aria-pressed', 'true');
    expect(fast).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(fast);
    expect(fast).toHaveAttribute('aria-pressed', 'true');
    expect(smooth).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() =>
      expect(fetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true),
    );
    const [, patch] = fetch.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
    expect(JSON.parse(String(patch!.body)).profile.transition).toBe('fast');
  });
});

describe('Profile editor declining temperature', () => {
  it('reads a profile saved without it as off, and saves it turned on', async () => {
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/fellow/status') return json(200, { optedIn: false });
      if (init?.method === 'PATCH') return json(200, {});
      return json(200, record('prf_lever', 'Lever'));
    });
    vi.stubGlobal('fetch', fetch);
    renderAt('/profiles/prf_lever');

    const group = await screen.findByRole('group', { name: 'Declining temperature' });
    const off = within(group).getByRole('button', { name: 'Off' });
    const on = within(group).getByRole('button', { name: 'On' });
    expect(off).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(on);
    expect(on).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() =>
      expect(fetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true),
    );
    const [, patch] = fetch.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
    expect(JSON.parse(String(patch!.body)).profile.decliningTemp).toBe(true);
  });
});

describe('Profile editor stage chips', () => {
  it('names an unlabelled stage the way the editor does, not by its identifier', async () => {
    const answer = stubProfiles();
    renderAt('/profiles/prf_light');
    const light = record('prf_light', 'Light Roast');
    light.profile = {
      ...light.profile,
      stages: light.profile.stages.map(({ label: _label, ...s }) => s),
    };
    await answer('prf_light', light);
    await screen.findByLabelText('Name');
    const chips = [...document.querySelectorAll('.stage-chip')].map((c) => c.textContent);
    expect(chips).toHaveLength(3);
    expect(chips[0]).toMatch(/^1 Pre-infusion/);
    expect(chips[1]).toMatch(/^2 Infusion/);
    expect(chips[2]).toMatch(/^3 Ramp down/);
  });
});
