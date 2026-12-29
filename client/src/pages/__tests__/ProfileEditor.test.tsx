import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LazyMotion, domMax } from 'motion/react';
import { Suspense, useEffect } from 'react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FELLOW_DRIFTED,
  FELLOW_NAME_TAKEN,
  FELLOW_SESSION_EXPIRED,
  PROFILE_DESCRIPTION_MAX,
  PROFILE_ROASTER_MAX,
  STOCK_PROFILES,
  formatRatio,
  roundF,
  totalDurationS,
  yieldG,
  type BrewProfileRecord,
} from '@brewlab/shared';
import ProfileEditor from '../ProfileEditor';
import ProfilePage from '../ProfilePage';
import type { SuggestionState } from '../../hooks/useSuggestProfile';
import { ToastProvider } from '../../components/Toast';

// The records below belong to usr_1, so the page is viewed by their owner unless a test says otherwise.
const auth = vi.hoisted(() => ({ viewer: 'usr_1', tempUnit: 'F' }));
vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ user: { id: auth.viewer, tempUnit: auth.tempUnit } }),
}));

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
    shareLink: null,
    lastPushedAt: null,
    machineState: null,
    machineCheckedAt: null,
    origin: 'local',
    sourceDeviceId: null,
    createdAt: '2026-10-01T00:00:00.000Z',
  } as BrewProfileRecord;
};

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

// Each profile answers only when its test says so.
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

const renderAt = (path: string, state?: unknown) =>
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={[{ pathname: path, state }]}>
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

    await answer('prf_classic', record('prf_classic', 'Classic 9 bar'));
    expect(screen.getByRole('heading', { level: 1, name: 'Classic 9 bar' })).toBeInTheDocument();
  });
});

describe('Profile editor with a suggested draft', () => {
  const lever = STOCK_PROFILES.find((p) => p.name === 'Lever')!;
  const classic = STOCK_PROFILES.find((p) => p.name === 'Classic 9 bar')!;
  const suggested: SuggestionState = {
    draft: { ...lever, id: 'suggested', name: 'Hi-Fi Espresso - Stepped down' },
    rationale: 'Soft and dark, so cooler and shorter.',
    coffeeName: 'Hi-Fi Espresso',
    coffeeId: 'cof_1',
    flavorGoal: 'sweetness',
    changes: ['Temperature 196 → 195 °F', 'Ramp down added: 7 to 6 bar over 5 s'],
  };

  // Router state is whatever history kept, so it is typed as unknown here too.
  const renderDraft = (state: unknown = suggested) =>
    render(
      <MemoryRouter initialEntries={[{ pathname: '/profiles/new', state }]}>
        <Routes>
          <Route path="/profiles/new" element={<ProfileEditor />} />
          <Route path="/profiles" element={<p>Your profiles</p>} />
        </Routes>
      </MemoryRouter>,
      { wrapper: ToastProvider },
    );
  const bodyAnswer = () =>
    json(200, {
      profile: { ...classic, id: 'suggested', name: 'Hi-Fi Espresso - Classic 9 bar' },
      rationale: 'Full pressure and a short ratio for weight.',
      coffeeName: 'Hi-Fi Espresso',
      flavorGoal: 'body',
      changes: ['Ratio 1:2.0 → 1:1.5'],
    });
  // Holds the model's answer until the test releases it.
  const stubPendingSuggest = () => {
    let release: () => void = () => {};
    stubSuggest(() => new Promise<Response>((r) => (release = () => r(bodyAnswer()))));
    return () => act(async () => release());
  };

  // Answers the suggestion route with `answer`, and everything else as a quiet Fellow status.
  const stubSuggest = (answer: () => Response | Promise<Response>) => {
    const fetch = vi.fn(async (url: string, _init?: RequestInit) =>
      url.startsWith('/api/ai/') ? answer() : json(200, { optedIn: false }),
    );
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };
  const aiCalls = (fetch: ReturnType<typeof stubSuggest>) =>
    fetch.mock.calls.filter(([url]) => String(url).startsWith('/api/ai/'));

  it('shows the draft under its name and explains it above the curve', async () => {
    stubSuggest(() => json(404));
    renderDraft();

    const note = await screen.findByRole('region', { name: 'For Hi-Fi Espresso' });
    expect(note).toHaveTextContent('Soft and dark, so cooler and shorter.');
    expect(note).toHaveTextContent('Nothing is saved yet');
    expect(screen.getByLabelText('Name')).toHaveValue('Hi-Fi Espresso - Stepped down');

    // The numbers as suggested sit beside the reasoning.
    const numbers = within(note).getByLabelText('As suggested');
    expect(numbers).toHaveTextContent(`${roundF(lever.brewTempC)}°F`);
    expect(numbers).toHaveTextContent(`${formatRatio(lever.ratio)}${yieldG(lever)} g out`);
    expect(numbers).toHaveTextContent(`${totalDurationS(lever)}s`);
  });

  it('lists what changed from the starting rules, and the goal it aimed for', async () => {
    stubSuggest(() => json(404));
    renderDraft();

    const note = await screen.findByRole('region', { name: 'For Hi-Fi Espresso' });
    const changes = within(note).getByRole('list', { name: 'Changed from the starting rules' });
    expect(
      within(changes)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(suggested.changes);
    expect(within(note).getByRole('button', { name: 'Sweetness' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('says so when the rules needed no changes', async () => {
    stubSuggest(() => json(404));
    renderDraft({ ...suggested, changes: [] });

    const note = await screen.findByRole('region', { name: 'For Hi-Fi Espresso' });
    expect(note).toHaveTextContent("Nothing. The rules' curve already suits this coffee.");
    expect(within(note).queryByRole('list')).not.toBeInTheDocument();
  });

  it('designs again for another goal and replaces the draft in place', async () => {
    const fetch = stubSuggest(bodyAnswer);
    renderDraft();

    const note = await screen.findByRole('region', { name: 'For Hi-Fi Espresso' });
    await userEvent.click(within(note).getByRole('button', { name: 'Body' }));

    expect(
      await within(note).findByText('Full pressure and a short ratio for weight.'),
    ).toBeVisible();
    const [call] = aiCalls(fetch);
    expect(call[0]).toBe('/api/ai/suggest-profile/cof_1');
    expect(JSON.parse(String(call[1]?.body))).toEqual({ goal: 'body' });
    expect(screen.getByLabelText('Name')).toHaveValue('Hi-Fi Espresso - Classic 9 bar');
    expect(within(note).getByRole('button', { name: 'Body' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(note).getByRole('listitem')).toHaveTextContent('Ratio 1:2.0 → 1:1.5');
  });

  it('asks before replacing edits, and asks the model nothing if you keep them', async () => {
    const fetch = stubSuggest(() => json(404));
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    renderDraft();

    const name = await screen.findByLabelText('Name');
    await userEvent.type(name, ' v2');
    await userEvent.click(screen.getByRole('button', { name: 'Clarity' }));

    expect(confirm).toHaveBeenCalledWith('Replace your changes with a new suggestion?');
    expect(aiCalls(fetch)).toHaveLength(0);
    expect(name).toHaveValue('Hi-Fi Espresso - Stepped down v2');
  });

  it('stays where the person went if they left while it was designing', async () => {
    const arrive = stubPendingSuggest();
    renderDraft();

    await userEvent.click(await screen.findByRole('button', { name: 'Body' }));
    await userEvent.click(screen.getAllByRole('link', { name: '← profiles' })[0]);
    await arrive();

    expect(screen.getByText('Your profiles')).toBeInTheDocument();
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
  });

  it('asks again before replacing edits made while it was designing', async () => {
    const arrive = stubPendingSuggest();
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    renderDraft();

    await userEvent.click(await screen.findByRole('button', { name: 'Body' }));
    const name = screen.getByLabelText('Name');
    await userEvent.type(name, ' v2');
    await arrive();

    expect(confirm).toHaveBeenCalledWith(
      'You changed the profile while it was designing. Replace your changes?',
    );
    expect(name).toHaveValue('Hi-Fi Espresso - Stepped down v2');
    expect(screen.getByRole('button', { name: 'Sweetness' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('opens a suggestion from before goals existed as a new profile instead of failing', async () => {
    stubSuggest(() => json(404));
    const { draft, rationale, coffeeName } = suggested;
    renderDraft({ draft, rationale, coffeeName });

    expect(await screen.findByRole('heading', { name: 'New profile' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'For Hi-Fi Espresso' })).not.toBeInTheDocument();
  });

  it('keeps the draft and says why when designing again fails', async () => {
    stubSuggest(() => json(429, { error: 'You have used today’s AI budget.' }));
    renderDraft();

    await userEvent.click(await screen.findByRole('button', { name: 'Body' }));

    expect(await screen.findByText('You have used today’s AI budget.')).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('Hi-Fi Espresso - Stepped down');
    expect(screen.getByRole('button', { name: 'Sweetness' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

// Answers the confirmation that comes before anything reaches Fellow.
async function confirmSend(name = 'Send') {
  const confirm = await screen.findByRole('dialog', { name: /to Fellow\?$/ });
  await act(async () => within(confirm).getByRole('button', { name }).click());
}

describe('Sending to Fellow', () => {
  it('says where the profile will land before sending, and sends nothing on Cancel', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url === '/api/fellow/status') return json(200, { optedIn: true, connected: true });
      return json(200, record('prf_lever', 'Lever'));
    });
    vi.stubGlobal('fetch', fetch);
    renderAt('/profiles/prf_lever');

    await userEvent.click(await screen.findByRole('button', { name: 'Send to Fellow' }));
    const confirm = screen.getByRole('dialog', { name: 'Send to Fellow?' });
    expect(
      within(confirm).getByText(/Adds “Lever” to your custom folder on Fellow as a new profile/),
    ).toBeInTheDocument();
    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fetch.mock.calls.some(([url]) => String(url).startsWith('/api/fellow/push'))).toBe(
      false,
    );
  });

  it('asks for a Fellow account when none is connected, saving and sending nothing', async () => {
    const fetch = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === '/api/fellow/status')
        return json(200, { optedIn: true, connected: false, devices: [] });
      return json(200, record('prf_lever', 'Lever'));
    });
    vi.stubGlobal('fetch', fetch);
    renderAt('/profiles/prf_lever');

    const send = await screen.findByRole('button', { name: 'Send to Fellow' });
    // Said when it is needed: on the page it would push the form down as it arrived.
    expect(screen.queryByRole('link', { name: /connect/i })).not.toBeInTheDocument();
    const group = screen.getByRole('group', { name: 'Transitions' });
    await userEvent.click(within(group).getByRole('button', { name: 'Fast' }));
    await userEvent.click(send);

    const dialog = screen.getByRole('dialog', { name: 'Connect your Fellow account' });
    expect(within(dialog).getByRole('link', { name: 'Connect Fellow' })).toHaveAttribute(
      'href',
      '/fellow',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fetch.mock.calls.every(([, init]) => (init?.method ?? 'GET') === 'GET')).toBe(true);
  });

  const serveRecord = (over: Partial<BrewProfileRecord>) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/fellow/status') return json(200, { optedIn: true, connected: true });
        return json(200, { ...record('prf_lever', 'Lever'), ...over });
      }),
    );

  it('hides Send for an untouched factory import, until it is edited', async () => {
    serveRecord({ origin: 'factory', syncState: 'pushed', fellowProfileId: 'fp_1' });
    renderAt('/profiles/prf_lever');

    const group = await screen.findByRole('group', { name: 'Transitions' });
    expect(screen.queryByRole('button', { name: /to Fellow/ })).not.toBeInTheDocument();
    await userEvent.click(within(group).getByRole('button', { name: 'Fast' }));
    expect(screen.getByRole('button', { name: 'Save to Fellow as a copy' })).toBeInTheDocument();
  });

  it('offers a saved but unsent edit of a factory import as a copy', async () => {
    serveRecord({ origin: 'factory', syncState: 'stale', fellowProfileId: 'fp_1' });
    renderAt('/profiles/prf_lever');
    expect(
      await screen.findByRole('button', { name: 'Save to Fellow as a copy' }),
    ).toBeInTheDocument();
  });

  it('keeps Send for a custom profile already on the machine', async () => {
    serveRecord({ origin: 'custom', syncState: 'pushed', fellowProfileId: 'fp_1' });
    renderAt('/profiles/prf_lever');
    expect(await screen.findByRole('button', { name: 'Send to Fellow' })).toBeInTheDocument();
  });

  it('saves unsaved edits before sending, so Fellow gets what is on screen', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/fellow/status') return json(200, { optedIn: true, connected: true });
        if (init?.method === 'PATCH') {
          calls.push('save');
          return json(200, {});
        }
        if (url === '/api/fellow/push/prf_lever') {
          calls.push('push');
          return json(200, { ok: true, message: 'Sent to your ES1.', warnings: [] });
        }
        return json(200, record('prf_lever', 'Lever'));
      }),
    );
    renderAt('/profiles/prf_lever');

    const group = await screen.findByRole('group', { name: 'Transitions' });
    await userEvent.click(within(group).getByRole('button', { name: 'Fast' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send to Fellow' }));
    const confirm = screen.getByRole('dialog', { name: 'Send to Fellow?' });
    expect(within(confirm).getByText(/unsaved changes are saved here first/)).toBeInTheDocument();
    await confirmSend('Save and send');

    expect(await screen.findByRole('dialog', { name: 'Sent' })).toBeInTheDocument();
    expect(calls).toEqual(['save', 'push']);
  });

  it('offers to make a sent profile active, leaving focus on Done', async () => {
    const fetch = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === '/api/fellow/status') return json(200, { optedIn: true, connected: true });
      if (url === '/api/fellow/push/prf_lever')
        return json(200, {
          ok: true,
          message: 'Sent to your ES1.',
          warnings: [],
          deviceId: 'FS_1',
          fellowProfileId: 'fp_1',
          active: false,
        });
      if (url === '/api/fellow/devices/FS_1/active-profile')
        return json(200, { activeProfileId: 'fp_1' });
      return json(200, record('prf_lever', 'Lever'));
    });
    vi.stubGlobal('fetch', fetch);
    renderAt('/profiles/prf_lever');
    await userEvent.click(await screen.findByRole('button', { name: 'Send to Fellow' }));
    await confirmSend();

    const done = await screen.findByRole('dialog', { name: 'Sent' });
    await waitFor(() => expect(within(done).getByRole('button', { name: 'Done' })).toHaveFocus());
    await userEvent.click(within(done).getByRole('button', { name: 'Activate' }));
    expect(await within(done).findByRole('button', { name: 'Active' })).toBeInTheDocument();
    const call = fetch.mock.calls.find(([url]) => url.endsWith('/active-profile'));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ profileId: 'fp_1' });
  });

  it('walks one dialog from confirm to sending to done, and cannot be closed mid-send', async () => {
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/fellow/status') return json(200, { optedIn: true, connected: true });
        if (url === '/api/fellow/push/prf_lever')
          return new Promise<Response>((resolve) => (answer = resolve));
        return json(200, record('prf_lever', 'Lever'));
      }),
    );
    renderAt('/profiles/prf_lever');

    await userEvent.click(await screen.findByRole('button', { name: 'Send to Fellow' }));
    const current = () =>
      within(screen.getByRole('list', { name: 'Sending to Fellow' })).getByRole('listitem', {
        current: 'step',
      });
    expect(current()).toHaveTextContent('Confirm');
    await confirmSend();

    const sending = await screen.findByRole('dialog', { name: 'Sending…' });
    expect(current()).toHaveTextContent('Send');
    expect(within(sending).queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Sending…' })).toBeInTheDocument();

    await act(async () =>
      answer(json(200, { ok: true, message: 'Sent to your ES1.', warnings: [] })),
    );
    const done = await screen.findByRole('dialog', { name: 'Sent' });
    expect(current()).toHaveTextContent('Done');
    expect(
      within(done).getByText('Sent to your ES1.', { selector: 'p:not([role])' }),
    ).toBeInTheDocument();
    // The Send button it replaced had focus, so focus moves on and the result is announced.
    await waitFor(() => expect(within(done).getByRole('button', { name: 'Done' })).toHaveFocus());
    expect(within(done).getByRole('status')).toHaveTextContent('Sent. Sent to your ES1.');
    await userEvent.click(within(done).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('says why not, and sends nothing, when saving the edits first fails', async () => {
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/fellow/status') return json(200, { optedIn: true, connected: true });
      if (init?.method === 'PATCH') return json(500, { error: 'Disk full' });
      return json(200, record('prf_lever', 'Lever'));
    });
    vi.stubGlobal('fetch', fetch);
    renderAt('/profiles/prf_lever');

    const group = await screen.findByRole('group', { name: 'Transitions' });
    await userEvent.click(within(group).getByRole('button', { name: 'Fast' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send to Fellow' }));
    await confirmSend('Save and send');

    const dialog = await screen.findByRole('dialog', { name: 'Not sent' });
    expect(
      within(dialog).getByText(/weren’t saved, so nothing was sent\. Disk full/, {
        selector: 'p:not([role])',
      }),
    ).toBeInTheDocument();
    expect(fetch.mock.calls.some(([url]) => String(url).startsWith('/api/fellow/push'))).toBe(
      false,
    );
  });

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
        if (url === '/api/fellow/status') return json(200, { optedIn: true, connected: true });
        if (url === '/api/fellow/push/prf_lever') return json(424, rejected);
        return json(200, record('prf_lever', 'Lever'));
      }),
    );
    renderAt('/profiles/prf_lever');

    const send = await screen.findByRole('button', { name: 'Send to Fellow' });
    await act(async () => send.click());
    await confirmSend();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Fellow said no')).toBeInTheDocument();
    expect(within(dialog).getByText(rejected.message)).toBeInTheDocument();
    expect(within(dialog).queryByText(/"statusCode"/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/raw response/i)).not.toBeInTheDocument();
  });

  it('says not sent, not that Fellow refused, when the machine already has the name', async () => {
    const message = 'Your Kitchen ES1 already has a profile named “Lever” — rename this one first.';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/fellow/status') return json(200, { optedIn: true, connected: true });
        if (url === '/api/fellow/push/prf_lever')
          return json(409, {
            ok: false,
            message,
            error: message,
            code: FELLOW_NAME_TAKEN,
            warnings: [],
          });
        return json(200, record('prf_lever', 'Lever'));
      }),
    );
    renderAt('/profiles/prf_lever');

    const send = await screen.findByRole('button', { name: 'Send to Fellow' });
    await act(async () => send.click());
    await confirmSend();

    const dialog = await screen.findByRole('dialog', { name: 'Not sent' });
    expect(within(dialog).getByText(message)).toBeInTheDocument();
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
        if (url === '/api/fellow/status') return json(200, { optedIn: true, connected: true });
        if (url === '/api/fellow/push/prf_lever') return json(424, expired);
        return json(200, record('prf_lever', 'Lever'));
      }),
    );
    renderAt('/profiles/prf_lever');

    const send = await screen.findByRole('button', { name: 'Send to Fellow' });
    await act(async () => send.click());
    await confirmSend();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('link', { name: /sign in to fellow again/i })).toHaveAttribute(
      'href',
      '/fellow',
    );
  });

  describe('when the machine copy was changed in the Fellow app', () => {
    const sent = record('prf_lever', 'Lever');
    const drifted = {
      ok: false,
      message: 'This profile was changed in the Fellow app after you sent it.',
      error: 'This profile was changed in the Fellow app after you sent it.',
      code: FELLOW_DRIFTED,
      changes: [{ label: 'Temperature', was: '199 °F', now: '203 °F' }],
      warnings: [],
    };

    function serve(onCall: (url: string, init?: RequestInit) => Response | undefined) {
      const fetch = vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/fellow/status') return json(200, { optedIn: true, connected: true });
        return (
          onCall(url, init) ??
          json(200, { ...sent, syncState: 'pushed', origin: 'custom', fellowProfileId: 'fp_1' })
        );
      });
      vi.stubGlobal('fetch', fetch);
      return fetch;
    }

    async function sendUntilDrift() {
      renderAt('/profiles/prf_lever');
      await userEvent.click(await screen.findByRole('button', { name: 'Send to Fellow' }));
      await userEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' }),
      );
      return screen.findByRole('dialog', { name: 'Changed in Fellow' });
    }

    it('shows what differs and sends nothing until a side is chosen', async () => {
      serve((url) => (url === '/api/fellow/push/prf_lever' ? json(409, drifted) : undefined));

      const dialog = await sendUntilDrift();

      const row = within(dialog).getByRole('row', { name: /Temperature/ });
      expect(within(row).getAllByRole('cell')).toHaveLength(2);
      expect(within(dialog).queryByRole('row', { name: /Dose/ })).not.toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Keep Mousetail and send' })).toBeEnabled();
    });

    it('sends again with overwrite when the user keeps the Mousetail copy', async () => {
      let first = true;
      const fetch = serve((url) => {
        if (url !== '/api/fellow/push/prf_lever') return undefined;
        if (first) {
          first = false;
          return json(409, drifted);
        }
        return json(200, { ok: true, message: 'Updated "Lever" on the machine.', warnings: [] });
      });

      const dialog = await sendUntilDrift();
      await userEvent.click(
        within(dialog).getByRole('button', { name: 'Keep Mousetail and send' }),
      );

      expect(await screen.findByRole('dialog', { name: 'Sent' })).toBeInTheDocument();
      const pushes = fetch.mock.calls.filter(([url]) => url === '/api/fellow/push/prf_lever');
      expect(JSON.parse(String(pushes[1][1]?.body))).toEqual({ overwrite: true });
    });

    it('offers sign-in again when the session expires while taking Fellow’s copy', async () => {
      const expired = { error: 'Your Fellow sign-in has expired.', code: FELLOW_SESSION_EXPIRED };
      serve((url) => {
        if (url === '/api/fellow/push/prf_lever') return json(409, drifted);
        if (url === '/api/fellow/pull/prf_lever') return json(424, expired);
        return undefined;
      });

      const dialog = await sendUntilDrift();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Use Fellow’s version' }));

      const failed = await screen.findByRole('dialog', { name: 'Not updated' });
      expect(
        within(failed).getByRole('link', { name: /sign in to fellow again/i }),
      ).toHaveAttribute('href', '/fellow');
    });

    it("takes Fellow's copy without sending when the user chooses it", async () => {
      const fetch = serve((url) =>
        url === '/api/fellow/push/prf_lever' ? json(409, drifted) : undefined,
      );

      const dialog = await sendUntilDrift();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Use Fellow’s version' }));

      expect(
        await screen.findByRole('dialog', { name: 'Updated from Fellow' }),
      ).toBeInTheDocument();
      expect(fetch.mock.calls.some(([url]) => url === '/api/fellow/pull/prf_lever')).toBe(true);
      expect(fetch.mock.calls.filter(([url]) => url === '/api/fellow/push/prf_lever')).toHaveLength(
        1,
      );
    });
  });
});

describe('Profile editor phone bar', () => {
  it('keeps duration, dose, yield and ratio current as the recipe changes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/fellow/status'
          ? json(200, { optedIn: false })
          : json(200, record('prf_lever', 'Lever')),
      ),
    );
    const { container } = renderAt('/profiles/prf_lever');
    const dose = await screen.findByLabelText('Dose (g)');
    const ratio = screen.getByLabelText(/^Ratio/);
    await userEvent.clear(dose);
    await userEvent.type(dose, '20');
    await userEvent.clear(ratio);
    await userEvent.type(ratio, '2.5');
    await userEvent.tab();

    const readout = container.querySelector('.profile-readout');
    expect(readout).toHaveTextContent('20→50 g');
    expect(readout).toHaveTextContent(/\d+ s · 1:2\.5/);
    expect(readout).not.toHaveTextContent('Lever');
  });
});

describe('Profile editor names', () => {
  it('keeps the edits and says why when the name is already taken', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH')
          return json(409, { error: 'You already have a profile named “Classic 9 bar”.' });
        if (url === '/api/fellow/status') return json(200, { optedIn: false });
        return json(200, record('prf_lever', 'Lever'));
      }),
    );
    renderAt('/profiles/prf_lever');

    const name = await screen.findByLabelText('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Classic 9 bar');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    // The toast title and its live-region copy both carry the message.
    expect(
      (await screen.findAllByText('You already have a profile named “Classic 9 bar”.')).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });
});

describe('Profile editor description', () => {
  const withDescription = (description: string) => ({
    ...record('prf_lever', 'Lever'),
    description,
  });

  it("edits a long description, like Fellow's own, in a box that shows all of it", async () => {
    const answer = stubProfiles();
    renderAt('/profiles/prf_lever');
    const notes = 'Designed to reduce extraction. '.repeat(18).trim();
    await answer('prf_lever', withDescription(notes));

    const field = screen.getByLabelText(/^Description/);
    expect(screen.getAllByText('Optional')).toHaveLength(2);
    expect(field.tagName).toBe('TEXTAREA');
    expect(field).toHaveValue(notes);
    expect(field).toHaveAttribute('maxLength', String(PROFILE_DESCRIPTION_MAX));
    // Well short of the limit, so no count.
    expect(screen.queryByText(/characters$/)).toBeNull();
  });

  it('counts the characters once the description nears the limit', async () => {
    const answer = stubProfiles();
    renderAt('/profiles/prf_lever');
    await answer('prf_lever', withDescription('x'.repeat(PROFILE_DESCRIPTION_MAX - 100)));

    expect(
      screen.getByText(`${PROFILE_DESCRIPTION_MAX - 100} of ${PROFILE_DESCRIPTION_MAX} characters`),
    ).toBeInTheDocument();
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
    expect(dose).toHaveValue('20');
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
    expect(temp).toHaveValue('122');
    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent('Temp set to 122 °F');
    expect(toast).toHaveTextContent(
      '93 °F is past what the ES1 takes. Temperatures here are in Fahrenheit.',
    );
  });
});

describe('Profile editor in Celsius', () => {
  const lever = record('prf_lever', 'Lever');
  const patched = (over: Partial<BrewProfileRecord> = {}) => {
    const fetch = vi.fn(async (url: string, _init?: RequestInit) =>
      url === '/api/profiles/prf_lever'
        ? json(200, { ...lever, ...over })
        : json(200, { optedIn: false }),
    );
    vi.stubGlobal('fetch', fetch);
    return () => {
      const call = fetch.mock.calls.find(([, init]) => init?.method === 'PATCH');
      return JSON.parse(String(call?.[1]?.body)).profile.brewTempC as number;
    };
  };
  beforeEach(() => {
    auth.tempUnit = 'C';
  });
  afterEach(() => {
    auth.tempUnit = 'F';
  });

  it('moves in half degrees from 50 to 94 and saves what was typed', async () => {
    const saved = patched();
    renderAt('/profiles/prf_lever');
    const temp = await screen.findByLabelText('Temp (°C)');
    expect(temp).toHaveAttribute('min', '50');
    expect(temp).toHaveAttribute('max', '94');
    expect(temp).toHaveAttribute('step', '0.5');
    await userEvent.clear(temp);
    await userEvent.type(temp, '92.5');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved()).toBe(92.5));
  });

  it('keeps the exact stored temperature when something else is edited', async () => {
    const saved = patched({ profile: { ...lever.profile, brewTempC: 93.88 } });
    renderAt('/profiles/prf_lever');
    expect(await screen.findByLabelText('Temp (°C)')).toHaveValue('94');
    const dose = screen.getByLabelText('Dose (g)');
    await userEvent.clear(dose);
    await userEvent.type(dose, '17');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved()).toBe(93.88));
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
    expect(ratio).toHaveValue('2.5');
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
    expect(temp).toHaveValue('199');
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
    await answer('prf_light', record('prf_light', 'Light roast'));
    const seconds = await Promise.all(
      ['Pre-infusion seconds', 'Infusion seconds', 'Ramp-down seconds'].map((name) =>
        screen.findByLabelText(name),
      ),
    );
    for (const input of seconds) expect(input).toHaveAttribute('max', '120');

    const ramp = seconds[2];
    await userEvent.clear(ramp);
    await userEvent.type(ramp, '90');
    await userEvent.tab();
    expect(ramp).toHaveValue('90');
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

describe('Profile editor roaster', () => {
  it('shows an imported roaster under Name, and saves an edit to it', async () => {
    const lever = record('prf_lever', 'Lever');
    lever.profile = { ...lever.profile, roasterName: 'Onyx' };
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/fellow/status') return json(200, { optedIn: false });
      if (init?.method === 'PATCH') return json(200, {});
      return json(200, lever);
    });
    vi.stubGlobal('fetch', fetch);
    renderAt('/profiles/prf_lever');

    const roaster = await screen.findByLabelText(/^Roaster/);
    expect(roaster).toHaveValue('Onyx');
    expect(roaster).toHaveAttribute('maxLength', String(PROFILE_ROASTER_MAX));
    const name = screen.getByLabelText('Name');
    expect(name.compareDocumentPosition(roaster) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await userEvent.clear(roaster);
    await userEvent.type(roaster, 'Tim Wendelboe');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() =>
      expect(fetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true),
    );
    const [, patch] = fetch.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
    expect(JSON.parse(String(patch!.body)).profile.roasterName).toBe('Tim Wendelboe');
  });

  it('is empty for a profile without one', async () => {
    const answer = stubProfiles();
    renderAt('/profiles/prf_lever');
    await answer('prf_lever', record('prf_lever', 'Lever'));
    expect(await screen.findByLabelText(/^Roaster/)).toHaveValue('');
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
    const light = record('prf_light', 'Light roast');
    light.profile = {
      ...light.profile,
      stages: light.profile.stages.map(({ label: _label, ...s }) => s),
    };
    await answer('prf_light', light);
    await screen.findByLabelText('Name');
    const rows = [...document.querySelectorAll('.phase-name')].map((c) =>
      c.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatch(/^Pre-infusion/);
    expect(rows[1]).toMatch(/^Infusion/);
    expect(rows[2]).toMatch(/^Ramp down/);
  });
});

describe('Profile editor unsaved changes', () => {
  it('drops the saved check on the next edit and says the changes are unsaved', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/fellow/status') return json(200, { optedIn: false });
        if (init?.method === 'PATCH') return json(200, {});
        return json(200, record('prf_lever', 'Lever'));
      }),
    );
    renderAt('/profiles/prf_lever');

    const save = await screen.findByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();

    const group = screen.getByRole('group', { name: 'Transitions' });
    await userEvent.click(within(group).getByRole('button', { name: 'Fast' }));
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    expect(save).toBeEnabled();

    await userEvent.click(save);
    expect(await screen.findByRole('button', { name: 'Saved' })).toBeInTheDocument();
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    // The reload returns the original record, so Smooth makes the form clean; Fast is a fresh edit.
    await userEvent.click(within(group).getByRole('button', { name: 'Smooth' }));
    await userEvent.click(within(group).getByRole('button', { name: 'Fast' }));
    expect(screen.queryByRole('button', { name: 'Saved' })).not.toBeInTheDocument();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });
});

describe('Profile editor refreshing in the background', () => {
  // Opened once already, so the next visit draws the remembered copy while it asks again.
  async function revisit() {
    let answer: (body: BrewProfileRecord) => void = () => {};
    let held = false;
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/fellow/status') return json(200, { optedIn: false });
      if (init?.method === 'PATCH') return json(200, {});
      if (!held) return json(200, record('prf_lever', 'Lever'));
      return new Promise<Response>((resolve) => {
        answer = (body) => resolve(json(200, body));
      });
    });
    vi.stubGlobal('fetch', fetch);
    const first = renderAt('/profiles/prf_lever');
    await screen.findByRole('heading', { level: 1, name: 'Lever' });
    first.unmount();

    held = true;
    fetch.mockClear();
    renderAt('/profiles/prf_lever');
    await vi.waitFor(() =>
      expect(fetch.mock.calls.some(([url]) => url === '/api/profiles/prf_lever')).toBe(true),
    );
    return async (body: BrewProfileRecord) => {
      await act(async () => answer(body));
    };
  }

  it('keeps what was typed before the refresh arrives, and still counts it as unsaved', async () => {
    const refresh = await revisit();
    await userEvent.type(screen.getByLabelText(/^Name/), ' at home');

    await refresh(record('prf_lever', 'Lever'));

    expect(screen.getByLabelText(/^Name/)).toHaveValue('Lever at home');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('shows the newer copy when nothing was typed', async () => {
    const refresh = await revisit();

    await refresh({ ...record('prf_lever', 'Lever'), description: 'Changed on another device' });

    expect(screen.getByLabelText(/^Description/)).toHaveValue('Changed on another device');
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
  });
});

describe('Profile editor while saving', () => {
  it('keeps what was typed after Save was pressed, as a new unsaved change', async () => {
    let finishSave: () => void = () => {};
    let saved = record('prf_lever', 'Lever');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/fellow/status') return json(200, { optedIn: false });
        if (init?.method === 'PATCH') {
          const { profile, name } = JSON.parse(String(init.body)) as BrewProfileRecord;
          saved = { ...saved, name, profile };
          return new Promise<Response>((resolve) => {
            finishSave = () => resolve(json(200, {}));
          });
        }
        return json(200, saved);
      }),
    );
    renderAt('/profiles/prf_lever');
    const name = await screen.findByLabelText(/^Name/);
    await userEvent.type(name, ' at');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await userEvent.type(name, ' home');
    await act(async () => finishSave());

    await waitFor(() => expect(screen.getByText('Unsaved changes')).toBeInTheDocument());
    expect(name).toHaveValue('Lever at home');
  });
});

describe('Profile editor after creating a profile', () => {
  const suggested: SuggestionState = {
    draft: { ...STOCK_PROFILES.find((p) => p.name === 'Lever')!, id: 'suggested' },
    rationale: 'Soft and dark, so cooler and shorter.',
    coffeeName: 'Hi-Fi Espresso',
    coffeeId: 'cof_1',
    flavorGoal: 'sweetness',
    changes: [],
  };

  // Reading the new profile back, and designing for another goal, wait until the test releases them.
  function openSuggestion() {
    const created = { ...record('prf_new', 'Lever'), updatedAt: '2026-12-01T00:00:00.000Z' };
    let release = () => {};
    let design = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/fellow/status') return json(200, { optedIn: false });
        if (url.startsWith('/api/ai/')) {
          const late = {
            profile: { ...suggested.draft, name: 'Late design' },
            rationale: 'Too late.',
            coffeeName: 'Hi-Fi Espresso',
            flavorGoal: 'body',
            changes: [],
          };
          return new Promise<Response>((resolve, reject) => {
            design = () => resolve(json(200, late));
            // As fetch does: a cancelled request fails at once.
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          });
        }
        if (init?.method === 'POST') return json(201, created);
        return new Promise<Response>((r) => (release = () => r(json(200, created))));
      }),
    );
    render(
      <ToastProvider>
        <LazyMotion features={domMax}>
          <MemoryRouter initialEntries={[{ pathname: '/profiles/new', state: suggested }]}>
            <Suspense fallback={null}>
              <Routes>
                <Route path="/profiles/new" element={<ProfilePage at="mine" />} />
                <Route path="/profiles/:id" element={<ProfilePage at="mine" />} />
              </Routes>
            </Suspense>
          </MemoryRouter>
        </LazyMotion>
      </ToastProvider>,
    );
    return {
      release: () => act(async () => release()),
      // Waits a turn, so an answer that should be dropped has had its chance to land.
      design: () =>
        act(async () => {
          design();
          await new Promise((r) => setTimeout(r));
        }),
    };
  }

  it('stays on screen with the saved check in the button, and folds the suggestion away', async () => {
    openSuggestion();
    const name = await screen.findByLabelText('Name');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('button', { name: 'Saved' })).toBeInTheDocument();
    // The same field, not a new one: the editor was never taken down.
    expect(screen.getByLabelText('Name')).toBe(name);
    await waitFor(() =>
      expect(screen.queryByText('Suggested starting point')).not.toBeInTheDocument(),
    );
  });

  it('keeps what is typed while the new profile is read back', async () => {
    const { release } = openSuggestion();
    const name = await screen.findByLabelText('Name');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: 'Saved' });

    await userEvent.type(name, ' two');
    await release();

    expect(name).toHaveValue('Lever two');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });

  it('keeps an edit made the moment the saved profile is on screen', async () => {
    openSuggestion();
    const name = await screen.findByLabelText<HTMLInputElement>('Name');
    const save = screen.getByRole('button', { name: 'Save' });

    // act() would run every effect before the edit; in a browser one can land right after the commit.
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
    const typed = new Promise<void>((resolve) => {
      const observer = new MutationObserver(() => {
        // Disabled once the page is the saved profile's, with nothing to save.
        if (!(save as HTMLButtonElement).disabled) return;
        observer.disconnect();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          name,
          'Lever two',
        );
        name.dispatchEvent(new Event('input', { bubbles: true }));
        resolve();
      });
      observer.observe(save, { attributes: true });
    });
    save.click();
    await typed;
    await new Promise((r) => setTimeout(r, 50));
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

    expect(name).toHaveValue('Lever two');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });

  it('drops a design still on its way when the suggestion is saved', async () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal('confirm', confirm);
    const { design } = openSuggestion();
    const name = await screen.findByLabelText('Name');
    await userEvent.click(screen.getByRole('button', { name: 'Body' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: 'Saved' });

    await design();

    expect(confirm).not.toHaveBeenCalled();
    // The same field still on screen, not a new one with the late design in it.
    expect(screen.getByLabelText('Name')).toBe(name);
    expect(name).toHaveValue('Lever');
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
  });
});

describe('Profile editor phase steps', () => {
  const lever = () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/fellow/status'
          ? json(200, { optedIn: false })
          : json(200, record('prf_lever', 'Lever')),
      ),
    );
    renderAt('/profiles/prf_lever');
  };

  const choose = async (menu: string, item: string) => {
    await userEvent.click(screen.getByRole('button', { name: menu }));
    await userEvent.click(screen.getByRole('menuitem', { name: item }));
  };

  it('duplicates a step right after itself, and moves focus to the copy', async () => {
    lever();
    const before = (await screen.findAllByLabelText(/^(Infusion|Step \d+) seconds$/)).length;
    await choose('More for step 1', 'Duplicate');
    const after = screen.getAllByLabelText(/^Step \d+ seconds$/);
    expect(after).toHaveLength(before + 1);
    expect(after[1]).toHaveFocus();
    expect(after[1]).toHaveValue((after[0] as HTMLInputElement).value);
  });

  it('keeps focus on a step it moves, and says where it went', async () => {
    lever();
    await screen.findByLabelText('Ramp-down seconds');
    await choose('More for step 1', 'Move later');
    expect(screen.getByRole('button', { name: 'More for step 2' })).toHaveFocus();
    expect(screen.getByText('Step 1 moved to 2.')).toBeInTheDocument();

    // At the end there is no later to move to.
    const steps = screen.getAllByLabelText(/^Step \d+ seconds$/).length;
    await choose(`More for step ${steps - 1}`, 'Move later');
    await userEvent.click(screen.getByRole('button', { name: `More for step ${steps}` }));
    expect(screen.getByRole('menuitem', { name: 'Move earlier' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Move later' })).not.toBeInTheDocument();
  });

  it('never lets a ramp down end above where the last step ends', async () => {
    lever();
    const end = await screen.findByLabelText('Ramp-down end bar');
    const lastBar = screen
      .getAllByLabelText(/^(Infusion|Step \d+) bar$/)
      .at(-1) as HTMLInputElement;
    expect(end).toHaveAttribute('max', lastBar.value);

    await userEvent.clear(lastBar);
    await userEvent.type(lastBar, '2');
    await userEvent.tab();
    expect(Number((end as HTMLInputElement).value)).toBeLessThanOrEqual(2);
  });

  it('keeps a step pressure typed with a decimal comma', async () => {
    lever();
    await screen.findByLabelText('Ramp-down end bar');
    const lastBar = screen
      .getAllByLabelText(/^(Infusion|Step \d+) bar$/)
      .at(-1) as HTMLInputElement;
    await userEvent.clear(lastBar);
    await userEvent.type(lastBar, '5,8');
    await userEvent.tab();
    expect(lastBar).toHaveValue('5.8');
  });

  it('waits for the last step to be left before bringing the ramp end down, and says so', async () => {
    lever();
    const end = (await screen.findByLabelText('Ramp-down end bar')) as HTMLInputElement;
    const lastBar = () =>
      screen.getAllByLabelText(/^(Infusion|Step \d+) bar$/).at(-1) as HTMLInputElement;

    await userEvent.clear(lastBar());
    await userEvent.type(lastBar(), '9');
    await userEvent.tab();
    await userEvent.clear(end);
    await userEvent.type(end, '5.5');
    await userEvent.tab();

    // On the way to 5.8 the field reads 5, below the end: nothing is cut there.
    await userEvent.clear(lastBar());
    await userEvent.type(lastBar(), '5.8');
    await userEvent.tab();
    expect(end).toHaveValue('5.5');
    expect(screen.queryByText(/Ramp-down end set to/)).not.toBeInTheDocument();

    await userEvent.clear(lastBar());
    await userEvent.type(lastBar(), '4');
    await userEvent.tab();
    expect(end).toHaveValue('4');
    expect(await screen.findByText('Ramp-down end set to 4 bar')).toBeInTheDocument();
  });

  // iOS keeps the focus in a field when Save is tapped, so no blur comes first.
  it('brings the ramp end down on Save even when the step field was never left', async () => {
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/fellow/status') return json(200, { optedIn: false });
      if (init?.method === 'PATCH') return json(200, {});
      return json(200, record('prf_lever', 'Lever'));
    });
    vi.stubGlobal('fetch', fetch);
    renderAt('/profiles/prf_lever');
    const end = (await screen.findByLabelText('Ramp-down end bar')) as HTMLInputElement;
    const lastBar = () =>
      screen.getAllByLabelText(/^(Infusion|Step \d+) bar$/).at(-1) as HTMLInputElement;

    await userEvent.clear(lastBar());
    await userEvent.type(lastBar(), '9');
    await userEvent.tab();
    await userEvent.clear(end);
    await userEvent.type(end, '7');
    await userEvent.tab();

    await userEvent.clear(lastBar());
    await userEvent.type(lastBar(), '5');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await vi.waitFor(() =>
      expect(fetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true),
    );
    const [, patch] = fetch.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
    const stages = JSON.parse(String(patch!.body)).profile.stages as {
      kind: string;
      pressureBar: number;
      endPressureBar: number;
    }[];
    const ramp = stages.find((s) => s.kind === 'rampdown')!;
    expect(ramp.pressureBar).toBe(5);
    expect(ramp.endPressureBar).toBe(5);
    expect(await screen.findByText('Ramp-down end set to 5 bar')).toBeInTheDocument();
  });

  it('moves focus to where a phase went when it is removed and added', async () => {
    lever();
    await screen.findByLabelText('Pre-infusion seconds');
    await choose('More for pre-infusion', 'Remove pre-infusion');
    expect(screen.getByRole('button', { name: 'Add pre-infusion' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Add pre-infusion' }));
    expect(screen.getByLabelText('Pre-infusion seconds')).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Add pre-infusion' })).not.toBeInTheDocument();
  });

  it('removes a step and puts focus on the step that took its place', async () => {
    lever();
    const before = (await screen.findAllByLabelText(/^Step \d+ seconds$/)).length;
    await choose('More for step 1', 'Remove');
    const after = screen.queryAllByLabelText(/^(Infusion|Step \d+) seconds$/);
    expect(after).toHaveLength(before - 1);
    expect(after[0]).toHaveFocus();
    expect(screen.getByText('Step 1 removed.')).toBeInTheDocument();
  });

  it('brings back what pre-infusion was set to when it is turned off and on again', async () => {
    lever();
    const seconds = await screen.findByLabelText('Pre-infusion seconds');
    await userEvent.clear(seconds);
    await userEvent.type(seconds, '9');
    await userEvent.tab();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();

    await choose('More for pre-infusion', 'Remove pre-infusion');
    expect(screen.queryByLabelText('Pre-infusion seconds')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add pre-infusion' }));
    expect(screen.getByLabelText('Pre-infusion seconds')).toHaveValue('9');
  });

  it('counts turning a phase off and on again as no change', async () => {
    lever();
    await screen.findByLabelText('Ramp-down seconds');
    await choose('More for ramp down', 'Remove ramp down');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add ramp down' }));
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('brings a parked ramp down to the steps without a toast when it comes back', async () => {
    lever();
    const end = await screen.findByLabelText('Ramp-down end bar');
    await userEvent.clear(end);
    await userEvent.type(end, '5');
    await userEvent.tab();
    await choose('More for ramp down', 'Remove ramp down');

    const lastBar = screen.getAllByLabelText(/^(Infusion|Step \d+) bar$/).at(-1)!;
    await userEvent.clear(lastBar);
    await userEvent.type(lastBar, '3');
    await userEvent.tab();
    await userEvent.click(screen.getByRole('button', { name: 'Add ramp down' }));

    expect(screen.getByLabelText('Ramp-down end bar')).toHaveValue('3');
    expect(screen.queryByText(/Ramp-down end set to/)).not.toBeInTheDocument();
  });
});

describe('Profile editor curve notes', () => {
  it('says the curve leaves out a declining temperature, only while it is on', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/fellow/status'
          ? json(200, { optedIn: false })
          : json(200, record('prf_lever', 'Lever')),
      ),
    );
    renderAt('/profiles/prf_lever');
    const group = await screen.findByRole('group', { name: 'Declining temperature' });
    expect(screen.queryByText(/cools through the shot/)).not.toBeInTheDocument();
    await userEvent.click(within(group).getByRole('button', { name: 'On' }));
    expect(screen.getByText(/cools through the shot/)).toBeInTheDocument();
  });
});

describe('syncing with Fellow', () => {
  const sent = {
    origin: 'custom',
    syncState: 'pushed',
    fellowProfileId: 'fp_1',
    sourceDeviceId: 'FS_1',
  } as const;

  // Records every call; the profile and what /fellow/check answers are the test's to set.
  function serve(over: Partial<BrewProfileRecord>, check: () => Response) {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? 'GET'} ${url}`);
        if (url === '/api/fellow/status') return json(200, { optedIn: true, connected: true });
        if (url === '/api/fellow/check/prf_lever') return check();
        if (url === '/api/fellow/push/prf_lever')
          return json(200, { ok: true, message: 'Updated "Lever" on the machine.', warnings: [] });
        return json(200, { ...record('prf_lever', 'Lever'), ...over });
      }),
    );
    return calls;
  }

  const sync = async () => {
    renderAt('/profiles/prf_lever');
    await userEvent.click(await screen.findByRole('button', { name: 'Sync with Fellow' }));
  };

  it('is offered only for a profile that was sent from Mousetail', async () => {
    serve({}, () => json(200, { status: 'in_sync' }));
    renderAt('/profiles/prf_lever');
    await screen.findByRole('button', { name: 'Send to Fellow' });
    expect(screen.queryByRole('button', { name: 'Sync with Fellow' })).toBeNull();
  });

  it('replaces Send for a profile already on the machine, so there is one button', async () => {
    serve(sent, () => json(200, { status: 'in_sync' }));
    renderAt('/profiles/prf_lever');

    expect(await screen.findByRole('button', { name: 'Sync with Fellow' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send to Fellow' })).toBeNull();
  });

  it('marks the button when there are changes the machine does not have', async () => {
    serve({ ...sent, syncState: 'stale' }, () => json(200, { status: 'in_sync' }));
    renderAt('/profiles/prf_lever');

    const button = await screen.findByRole('button', { name: 'Sync with Fellow' });
    expect(button).toHaveAttribute('data-unsent', 'true');
    // The dot is explained on hover, and the browser's own title would only say it twice.
    expect(button).not.toHaveAttribute('title');
    // Said to screen readers always, and shown on hover.
    expect(button).toHaveAccessibleDescription(/changes your machine doesn’t have yet/);
    await userEvent.hover(button);
    await vi.waitFor(() =>
      expect(document.querySelector('.tooltip')).toHaveTextContent(/doesn’t have yet/),
    );
  });

  it('marks the button for unsaved edits too', async () => {
    serve(sent, () => json(200, { status: 'in_sync' }));
    renderAt('/profiles/prf_lever');
    await screen.findByRole('button', { name: 'Sync with Fellow' });
    const group = screen.getByRole('group', { name: 'Transitions' });
    await userEvent.click(within(group).getByRole('button', { name: 'Fast' }));

    expect(screen.getByRole('button', { name: 'Sync with Fellow' })).toHaveAttribute(
      'data-unsent',
      'true',
    );
  });

  it('is not marked when the machine already has everything', async () => {
    serve(sent, () => json(200, { status: 'in_sync' }));
    renderAt('/profiles/prf_lever');

    const button = await screen.findByRole('button', { name: 'Sync with Fellow' });
    expect(button).not.toHaveAttribute('data-unsent');
    expect(button).toHaveAttribute('title', 'Sync with Fellow');
  });

  it('is not offered for a factory profile imported from the machine', async () => {
    serve({ ...sent, origin: 'factory' }, () => json(200, { status: 'in_sync' }));
    renderAt('/profiles/prf_lever');
    await screen.findByRole('group', { name: 'Transitions' });
    expect(screen.queryByRole('button', { name: 'Sync with Fellow' })).toBeNull();
  });

  it('says it is in sync, and sends nothing', async () => {
    const calls = serve(sent, () => json(200, { status: 'in_sync' }));
    await sync();

    const dialog = await screen.findByRole('dialog', { name: 'In sync' });
    expect(within(dialog).getByText(/matches the one on your machine/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /send/i })).toBeNull();
    expect(calls.some((c) => c.includes('/fellow/push'))).toBe(false);
  });

  const inSync = (active: boolean) => () =>
    json(200, { status: 'in_sync', deviceId: 'FS_1', fellowProfileId: 'fp_1', active });

  it('offers to make a profile that is in sync active, without sending it', async () => {
    const calls = serve(sent, inSync(false));
    await sync();

    const dialog = await screen.findByRole('dialog', { name: 'In sync' });
    expect(within(dialog).getByRole('button', { name: 'Done' })).toHaveFocus();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Activate' }));

    expect(await within(dialog).findByRole('button', { name: 'Active' })).toBeInTheDocument();
    expect(calls).toContain('PUT /api/fellow/devices/FS_1/active-profile');
    expect(calls).not.toContain('POST /api/fellow/push/prf_lever');
  });

  it('says a profile in sync is the active one, instead of offering to activate it', async () => {
    serve(sent, inSync(true));
    await sync();

    const dialog = await screen.findByRole('dialog', { name: 'In sync' });
    expect(within(dialog).getByText('This is your active profile.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Activate' })).toBeNull();
  });

  it('offers to send when Fellow is unchanged but this profile has unsent changes', async () => {
    const calls = serve({ ...sent, syncState: 'stale' }, inSync(false));
    await sync();

    const dialog = await screen.findByRole('dialog', { name: 'Fellow is unchanged' });
    // The machine's copy is the older one, so it is sent before it can be made active.
    expect(within(dialog).queryByRole('button', { name: 'Activate' })).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send to Fellow' }));

    expect(await screen.findByRole('dialog', { name: 'Sent' })).toBeInTheDocument();
    expect(calls).toContain('POST /api/fellow/push/prf_lever');
  });

  it('shows what changed in Fellow and lets the user choose a side', async () => {
    serve(sent, () =>
      json(200, {
        status: 'changed',
        changes: [{ label: 'Temperature', was: '199 °F', now: '203 °F' }],
      }),
    );
    await sync();

    const dialog = await screen.findByRole('dialog', { name: 'Changed in Fellow' });
    expect(within(dialog).getByRole('row', { name: /Temperature/ })).toHaveTextContent('203 °F');
    expect(within(dialog).getByRole('button', { name: 'Use Fellow’s version' })).toBeEnabled();
  });

  it('warns that using Fellow’s version discards unsaved edits', async () => {
    serve(sent, () =>
      json(200, {
        status: 'changed',
        changes: [{ label: 'Temperature', was: '199 °F', now: '203 °F' }],
      }),
    );
    renderAt('/profiles/prf_lever');
    await userEvent.type(await screen.findByLabelText(/^Description/), ' and sweet');
    await userEvent.click(screen.getByRole('button', { name: 'Sync with Fellow' }));

    const dialog = await screen.findByRole('dialog', { name: 'Changed in Fellow' });
    expect(within(dialog).getByText(/unsaved changes here/)).toBeInTheDocument();
  });

  it('replaces unsaved edits with Fellow’s version once it is chosen', async () => {
    const calls = serve(sent, () =>
      json(200, {
        status: 'changed',
        changes: [{ label: 'Temperature', was: '199 °F', now: '203 °F' }],
      }),
    );
    renderAt('/profiles/prf_lever');
    await userEvent.type(await screen.findByLabelText(/^Name/), ' at home');
    await userEvent.click(screen.getByRole('button', { name: 'Sync with Fellow' }));
    const dialog = await screen.findByRole('dialog', { name: 'Changed in Fellow' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Use Fellow’s version' }));

    // The answer to the pull is enough: nothing here waits on another read.
    await screen.findByRole('dialog', { name: 'Updated from Fellow' });
    expect(calls.at(-1)).toBe('POST /api/fellow/pull/prf_lever');
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Lever');
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
  });

  it('puts focus on the first action when the result arrives', async () => {
    serve(sent, () => json(200, { status: 'in_sync' }));
    await sync();

    const dialog = await screen.findByRole('dialog', { name: 'In sync' });
    expect(within(dialog).getByRole('button', { name: 'Done' })).toHaveFocus();
  });

  it('offers to send when there is no saved copy to compare, even with nothing unsent', async () => {
    const calls = serve(sent, () => json(200, { status: 'unknown' }));
    await sync();

    const dialog = await screen.findByRole('dialog', { name: 'Not checked' });
    expect(within(dialog).getByText(/replaces the version on your machine/)).toBeInTheDocument();
    expect(calls).not.toContain('POST /api/fellow/push/prf_lever');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send to Fellow' }));

    expect(await screen.findByRole('dialog', { name: 'Sent' })).toBeInTheDocument();
    expect(calls).toContain('POST /api/fellow/push/prf_lever');
  });

  it('offers to send the profile again when it is gone from the machine', async () => {
    const calls = serve(sent, () => json(200, { status: 'gone' }));
    await sync();

    const dialog = await screen.findByRole('dialog', { name: 'Not on your machine' });
    expect(within(dialog).getByText(/no longer on your machine/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send to Fellow' }));

    expect(await screen.findByRole('dialog', { name: 'Sent' })).toBeInTheDocument();
    expect(calls).toContain('POST /api/fellow/push/prf_lever');
  });

  it('offers sign-in again when the Fellow session has expired', async () => {
    serve(sent, () =>
      json(424, { error: 'Your Fellow sign-in has expired.', code: FELLOW_SESSION_EXPIRED }),
    );
    await sync();

    const dialog = await screen.findByRole('dialog', { name: 'Not checked' });
    expect(within(dialog).getByRole('link', { name: /sign in to fellow again/i })).toHaveAttribute(
      'href',
      '/fellow',
    );
  });
});

describe('publishing to Explore', () => {
  function serve(origin: BrewProfileRecord['origin']) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/fellow/status') return json(200, { optedIn: false });
        if (url === '/api/profiles/prf_lever/clone') return json(201, record('prf_copy', 'Lever'));
        if (url === '/api/profiles/prf_copy') return json(200, record('prf_copy', 'Lever'));
        return json(200, { ...record('prf_lever', 'Lever'), origin });
      }),
    );
    renderAt('/profiles/prf_lever');
  }

  it.each(['factory', 'drop'] as const)(
    'is not offered for a %s profile, but its copy can be published',
    async (origin) => {
      serve(origin);
      await userEvent.click(await screen.findByRole('button', { name: 'Duplicate' }));

      expect(await screen.findByRole('checkbox', { name: /Publish to Explore/ })).toBeEnabled();
      expect(screen.queryByText(/only a copy can be published/)).not.toBeInTheDocument();
    },
  );

  it('opens the copy at once, without waiting to load it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/fellow/status') return json(200, { optedIn: false });
        if (url === '/api/profiles/prf_lever/clone')
          return json(201, record('prf_copy', 'Classic 9 bar'));
        if (url === '/api/profiles/prf_copy') return new Promise<Response>(() => {});
        return json(200, { ...record('prf_lever', 'Lever'), origin: 'factory' });
      }),
    );
    renderAt('/profiles/prf_lever');
    await userEvent.click(await screen.findByRole('button', { name: 'Duplicate' }));
    expect(await screen.findByRole('heading', { name: 'Classic 9 bar' })).toBeInTheDocument();
  });

  it('leaves someone where they went when the copy arrives after they left', async () => {
    let finish: () => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/fellow/status') return json(200, { optedIn: false });
        if (url === '/api/profiles/prf_lever/clone')
          return new Promise<Response>((r) => {
            finish = () => r(json(201, record('prf_copy', 'Lever')));
          });
        return json(200, { ...record('prf_lever', 'Lever'), origin: 'factory' });
      }),
    );
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/profiles/prf_lever']}>
          <Driver />
          <Routes>
            <Route path="/profiles/:id" element={<ProfileEditor />} />
            <Route path="/shots" element={<p>Your shots</p>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Duplicate' }));
    act(() => go('/shots'));
    await act(async () => finish());

    expect(screen.getByText('Your shots')).toBeInTheDocument();
  });

  it('takes the place of the checkbox with why, on a Fellow original', async () => {
    serve('factory');
    expect(await screen.findByText(/only a copy can be published/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Publish to Explore/ })).toBeNull();
  });
});

describe('sharing through Fellow', () => {
  const LINK = 'https://brew.link/p/tOgFKQHSPZ/espresso';

  // Records every call; the profile and Fellow's share answer are the test's to set.
  const serve = (over: Partial<BrewProfileRecord>) => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? 'GET'} ${url}`);
        if (url === '/api/fellow/status') return json(200, { optedIn: true, connected: true });
        if (url === '/api/fellow/share/prf_lever') return json(200, { shareLink: LINK });
        return json(200, { ...record('prf_lever', 'Lever'), ...over });
      }),
    );
    return calls;
  };
  const sent = {
    origin: 'custom',
    syncState: 'pushed',
    fellowProfileId: 'fp_1',
    sourceDeviceId: 'FS_1',
  } as const;

  afterEach(() => {
    auth.viewer = 'usr_1';
  });

  it("doesn't offer to make a link for someone else's profile", async () => {
    auth.viewer = 'usr_2';
    serve(sent);
    renderAt('/profiles/prf_lever');
    await screen.findByRole('group', { name: 'Transitions' });
    expect(screen.queryByRole('button', { name: 'Share via Fellow' })).toBeNull();
  });

  it("shows someone else's profile's saved link without asking Fellow", async () => {
    auth.viewer = 'usr_2';
    const calls = serve({ ...sent, shareLink: LINK });
    renderAt('/profiles/prf_lever');
    await userEvent.click(await screen.findByRole('button', { name: 'Share via Fellow' }));
    expect(within(await screen.findByRole('dialog')).getByText(LINK)).toBeTruthy();
    expect(calls.some((c) => c.includes('/fellow/share'))).toBe(false);
  });

  it('offers no Share when the server would not know which machine holds the copy', async () => {
    serve({ ...sent, sourceDeviceId: null });
    renderAt('/profiles/prf_lever');
    await screen.findByRole('group', { name: 'Transitions' });
    expect(screen.queryByRole('button', { name: 'Share via Fellow' })).toBeNull();
  });

  it('offers Share only for our own profile while the machine has it as it is here', async () => {
    serve({ ...sent, syncState: 'stale' });
    const { unmount } = renderAt('/profiles/prf_lever');
    await screen.findByRole('button', { name: 'Sync with Fellow' });
    expect(screen.queryByRole('button', { name: 'Share via Fellow' })).toBeNull();
    unmount();

    serve(sent);
    renderAt('/profiles/prf_lever');
    expect(await screen.findByRole('button', { name: 'Share via Fellow' })).toBeInTheDocument();
    // An unsaved edit means the machine's copy is no longer the one on screen.
    const group = screen.getByRole('group', { name: 'Transitions' });
    await userEvent.click(within(group).getByRole('button', { name: 'Fast' }));
    expect(screen.queryByRole('button', { name: 'Share via Fellow' })).toBeNull();
  });

  it('asks Fellow for a link and shows it with a QR code', async () => {
    const calls = serve(sent);
    renderAt('/profiles/prf_lever');
    await userEvent.click(await screen.findByRole('button', { name: 'Share via Fellow' }));

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('link', { name: /Open in Fellow app/ })).toHaveAttribute(
      'href',
      LINK,
    );
    expect(within(dialog).getByTitle(/QR code for Lever/)).toBeTruthy();
    expect(calls).toContain('POST /api/fellow/share/prf_lever');
  });

  it('reuses the link it already has instead of making another', async () => {
    const calls = serve({ ...sent, shareLink: LINK });
    renderAt('/profiles/prf_lever');
    await userEvent.click(await screen.findByRole('button', { name: 'Share via Fellow' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(LINK)).toBeTruthy();
    expect(calls.some((c) => c.includes('/fellow/share'))).toBe(false);
  });
});
