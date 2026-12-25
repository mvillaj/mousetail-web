import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LazyMotion, MotionGlobalConfig, domMax } from 'motion/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FELLOW_SESSION_EXPIRED, makeStage, type FellowConnectionStatus } from '@brewlab/shared';
import Fellow from '../Fellow';

const authUser = vi.hoisted(() => ({ id: 'usr_1' }));
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ user: authUser }) }));

const NOTE = { name: 'A note on Fellow integration' };

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

// A tiny fake of the three Fellow routes the page touches before connecting.
function fakeServer(initial: FellowConnectionStatus, profiles: unknown[] = []) {
  let status = initial;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/fellow/status') return json(200, status);
    if (url === '/api/fellow/opt-in' && init?.method === 'POST') {
      status = { ...status, optedIn: true };
      return json(204);
    }
    if (url.endsWith('/profiles/parsed')) return json(200, profiles);
    if (url === '/api/fellow/opt-out' && init?.method === 'POST') {
      status = { optedIn: false, connected: false, devices: [] };
      return json(204);
    }
    return json(404, { error: `unexpected ${url}` });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const renderPage = () =>
  render(
    <LazyMotion features={domMax}>
      <MemoryRouter>
        <Fellow />
      </MemoryRouter>
    </LazyMotion>,
  );

beforeAll(() => {
  // Dialogs and tab panels come and go at once.
  MotionGlobalConfig.skipAnimations = true;
});
afterAll(() => {
  MotionGlobalConfig.skipAnimations = false;
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('Fellow page', () => {
  it('shows only the warning until the user opts in', async () => {
    fakeServer({ optedIn: false, connected: false, devices: [] });
    renderPage();
    expect(await screen.findByText(/read before turning on/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/fellow email/i)).not.toBeInTheDocument();
  });

  it('will not turn on until the box is ticked, then sends an explicit yes', async () => {
    const fetch = fakeServer({ optedIn: false, connected: false, devices: [] });
    renderPage();

    const enable = await screen.findByRole('button', { name: /turn on the fellow integration/i });
    expect(enable).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox', { name: /at my own risk/i }));
    expect(enable).toBeEnabled();
    fireEvent.click(enable);

    expect(await screen.findByLabelText(/fellow email/i)).toBeInTheDocument();
    const optIn = fetch.mock.calls.find(([url]) => url === '/api/fellow/opt-in');
    expect(JSON.parse(String(optIn?.[1]?.body))).toEqual({ accept: true });
  });

  it('turning it off brings the warning back', async () => {
    fakeServer({ optedIn: true, connected: false, devices: [] });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /^turn off$/i }));

    await waitFor(() => expect(screen.getByText(/read before turning on/i)).toBeInTheDocument());
    expect(screen.queryByLabelText(/fellow email/i)).not.toBeInTheDocument();
  });

  it('shows it is disconnecting, and blocks both ways out, until Fellow has answered', async () => {
    let status: FellowConnectionStatus = {
      optedIn: true,
      connected: true,
      email: 'me@example.com',
      devices: [],
    };
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url !== '/api/fellow/disconnect') return json(200, status);
        await answered;
        status = { optedIn: true, connected: false, devices: [] };
        return json(204);
      }),
    );
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
    expect(screen.getByRole('button', { name: 'Disconnecting…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Turn off' })).toBeDisabled();

    answer();
    expect(await screen.findByLabelText(/fellow email/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Turn off' })).toBeEnabled();
  });

  it("points to Fellow's pairing steps before the account is connected", async () => {
    fakeServer({ optedIn: true, connected: false, devices: [] });
    renderPage();

    const link = await screen.findByRole('link', { name: 'setup steps' });
    expect(link).toHaveAttribute('href', 'https://fellowproducts.com/pages/app');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('shows the experimental warning as a caution with an icon, and offers no raw JSON', async () => {
    fakeServer({
      optedIn: true,
      connected: true,
      email: 'me@example.com',
      devices: [
        {
          id: 'dev_1',
          displayName: 'Kitchen ES1',
          model: 'Espresso Series 1',
          supportsEspressoProfiles: true,
        },
      ],
      warning: 'Writes reach your real machine.',
    } as FellowConnectionStatus);
    renderPage();

    const warning = await screen.findByRole('region', NOTE);
    expect(
      screen.queryByText(/not affiliated with or endorsed by fellow/i),
    ).not.toBeInTheDocument();
    expect(warning).toHaveTextContent('Writes reach your real machine.');
    expect(warning.querySelector('svg')).not.toBeNull();
    expect(screen.queryByRole('button', { name: /raw json/i })).not.toBeInTheDocument();
  });

  it('hides the note once dismissed, and keeps it hidden on the next visit', async () => {
    fakeServer({
      optedIn: true,
      connected: false,
      devices: [],
      warning: 'Writes reach your real machine.',
    });
    const { unmount } = renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss note' }));
    expect(screen.queryByRole('region', NOTE)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    expect(screen.getByText(/not affiliated with or endorsed by fellow/i)).toBeInTheDocument();

    unmount();
    renderPage();
    await screen.findByLabelText(/fellow email/i);
    expect(screen.queryByRole('region', NOTE)).not.toBeInTheDocument();
  });

  it('still shows the note to another user on the same browser', async () => {
    localStorage.setItem('brewlab.fellowNoteDismissed.usr_other', '1');
    fakeServer({
      optedIn: true,
      connected: false,
      devices: [],
      warning: 'Writes reach your real machine.',
    });
    renderPage();

    expect(await screen.findByRole('region', NOTE)).toBeInTheDocument();
  });

  it('brings a dismissed note back when the user opts in again', async () => {
    localStorage.setItem(`brewlab.fellowNoteDismissed.${authUser.id}`, '1');
    fakeServer({
      optedIn: false,
      connected: false,
      devices: [],
      warning: 'Writes reach your real machine.',
    });
    renderPage();

    fireEvent.click(await screen.findByRole('checkbox', { name: /at my own risk/i }));
    fireEvent.click(screen.getByRole('button', { name: /turn on the fellow integration/i }));

    expect(await screen.findByRole('region', NOTE)).toBeInTheDocument();
  });

  it('loads a machine once however often its button is pressed, and keeps focus on it', async () => {
    const fetch = fakeServer({
      optedIn: true,
      connected: true,
      devices: [
        {
          id: 'FS_1',
          displayName: 'Kitchen ES1',
          model: 'ES1',
          family: 'espresso',
          supportsEspressoProfiles: true,
        },
      ],
    });
    renderPage();

    const open = await screen.findByRole('button', { name: 'Profiles on this machine' });
    open.focus();
    fireEvent.click(open);
    expect(open).toHaveTextContent('Loading…');
    // A disabled button would drop focus, leaving the dialog nothing to return to.
    expect(open).toBeEnabled();
    fireEvent.click(open);

    expect(await screen.findByRole('dialog')).toHaveFocus();
    expect(fetch.mock.calls.filter(([url]) => url.endsWith('/profiles/parsed'))).toHaveLength(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(open).toHaveFocus();
  });

  it('describes devices by model and firmware, keeping their ids out of the row', async () => {
    fakeServer({
      optedIn: true,
      connected: true,
      email: 'me@example.com',
      devices: [
        {
          id: 'FS_97b70d6f',
          displayName: 'Kitchen ES1',
          model: 'Espresso Series 1',
          family: 'espresso',
          firmware: '2.5.15',
          supportsEspressoProfiles: true,
        },
        {
          id: 'FB_ef3da0f4',
          displayName: 'Aiden',
          model: 'Aiden',
          family: 'brewer',
          firmware: '1.5.16',
          supportsEspressoProfiles: false,
        },
      ],
    });
    renderPage();

    // A renamed machine still says what it is; a model that repeats the name does not.
    expect(await screen.findByText('Espresso Series 1 · Firmware 2.5.15')).toBeInTheDocument();
    expect(screen.getByText('Firmware 1.5.16')).toBeInTheDocument();
    expect(screen.queryByText(/FS_97b70d6f|FB_ef3da0f4/)).not.toBeInTheDocument();
    expect(document.querySelector('[title*="FS_"], [title*="FB_"]')).toBeNull();
  });

  it("lists a machine's profiles with their peak pressure and no Fellow ids", async () => {
    fakeServer(
      {
        optedIn: true,
        connected: true,
        email: 'me@example.com',
        devices: [
          {
            id: 'FS_97b70d6f',
            displayName: 'Espresso Series 1',
            model: 'Espresso Series 1',
            family: 'espresso',
            supportsEspressoProfiles: true,
          },
        ],
      },
      [
        {
          remoteId: 'remote_abc123',
          name: 'Morning lever',
          origin: 'custom',
          editable: true,
          profile: {
            id: 'p1',
            name: 'Morning lever',
            doseG: 18,
            ratio: 2,
            brewTempC: 93,
            stages: [
              makeStage('preinfusion', { pressureBar: 3, endPressureBar: 3 }),
              makeStage('infusion', { pressureBar: 9, endPressureBar: 9 }),
            ],
          },
        },
      ],
    );
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /profiles on this machine/i }));

    const name = await screen.findByText('Morning lever');
    const row = name.closest('.fellow-row') as HTMLElement;
    expect(row).toHaveTextContent('2 stages · 9 bar peak');
    expect(row).not.toHaveTextContent('remote_abc123');
  });

  it("opens a machine's profiles in a dialog, a tab per folder", async () => {
    const profile = (remoteId: string, name: string, origin: string, editable = true) => ({
      remoteId,
      name,
      origin,
      editable,
      profile: {
        id: remoteId,
        name,
        doseG: 18,
        ratio: 2,
        brewTempC: 93,
        stages: [makeStage('infusion', { pressureBar: 9, endPressureBar: 9 })],
      },
    });
    fakeServer(
      {
        optedIn: true,
        connected: true,
        email: 'me@example.com',
        devices: [
          {
            id: 'FS_1',
            displayName: 'Kitchen ES1',
            model: 'Espresso Series 1',
            family: 'espresso',
            supportsEspressoProfiles: true,
          },
        ],
      },
      [
        profile('r1', 'Winter drop', 'drop'),
        profile('r2', 'Classic', 'factory', false),
        profile('r3', 'Turbo', 'factory', false),
      ],
    );
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /profiles on this machine/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Profiles on Kitchen ES1' });

    // Nothing of the user's own here, so it opens on the first folder with anything in it.
    const tabs = within(dialog).getAllByRole('tab');
    expect(tabs.map((t) => t.getAttribute('aria-label'))).toEqual([
      'Yours (0)',
      'Drops (1)',
      "Fellow's own (2)",
    ]);
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByRole('tabpanel')).toHaveTextContent('Winter drop');

    fireEvent.click(tabs[2]);
    await waitFor(() => expect(within(dialog).getByRole('tabpanel')).toHaveTextContent('Turbo'));
    const classic = within(dialog).getByText('Classic').closest('.fellow-row') as HTMLElement;
    expect(classic).toHaveTextContent('read-only');

    fireEvent.click(tabs[0]);
    expect(await within(dialog).findByText('None of yours yet')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  describe('making a profile active', () => {
    const machine: FellowConnectionStatus = {
      optedIn: true,
      connected: true,
      email: 'me@example.com',
      devices: [
        {
          id: 'FS_1',
          displayName: 'Kitchen ES1',
          model: 'Espresso Series 1',
          family: 'espresso',
          supportsEspressoProfiles: true,
        },
      ],
    };
    const profile = (remoteId: string, name: string, active: boolean) => ({
      remoteId,
      name,
      origin: 'custom',
      editable: true,
      active,
      profile: {
        id: remoteId,
        name,
        doseG: 18,
        ratio: 2,
        brewTempC: 93,
        stages: [makeStage('infusion', { pressureBar: 9, endPressureBar: 9 })],
      },
    });

    async function openList(answer: () => Response) {
      const serve = fakeServer(machine, [
        profile('r1', 'Morning lever', true),
        profile('r2', 'Turbo', false),
      ]);
      const fetch = vi.fn(async (url: string, init?: RequestInit) =>
        url === '/api/fellow/devices/FS_1/active-profile' ? answer() : serve(url, init),
      );
      vi.stubGlobal('fetch', fetch);
      renderPage();
      fireEvent.click(await screen.findByRole('button', { name: /profiles on this machine/i }));
      await screen.findByText('Turbo');
      return fetch;
    }
    const row = (name: string) =>
      within(screen.getByText(name, { selector: 'strong' }).closest('.fellow-row') as HTMLElement);

    it('moves the active tag to the chosen profile, and focus to what is left in its row', async () => {
      const fetch = await openList(() => json(200, { activeProfileId: 'r2' }));
      expect(row('Morning lever').getByText('active')).toBeInTheDocument();
      expect(row('Morning lever').queryByRole('button', { name: 'Make active' })).toBeNull();

      fireEvent.click(row('Turbo').getByRole('button', { name: 'Make active' }));

      expect(await row('Turbo').findByText('active')).toBeInTheDocument();
      expect(row('Morning lever').queryByText('active')).toBeNull();
      await waitFor(() =>
        expect(row('Turbo').getByRole('button', { name: 'Import' })).toHaveFocus(),
      );
      expect(screen.getByText('Turbo is active')).toHaveAttribute('role', 'status');
      const call = fetch.mock.calls.find(([url]) => url.endsWith('/active-profile'));
      expect(call?.[1]?.method).toBe('PUT');
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ profileId: 'r2' });
    });

    it('keeps the tag where it was and says why when Fellow refuses', async () => {
      await openList(() => json(424, { error: 'Fellow is down.' }));
      fireEvent.click(row('Turbo').getByRole('button', { name: 'Make active' }));

      expect(await screen.findByText('Fellow is down.')).toBeInTheDocument();
      expect(row('Morning lever').getByText('active')).toBeInTheDocument();
      expect(row('Turbo').getByRole('button', { name: 'Make active' })).toBeInTheDocument();
    });
  });

  describe('when Fellow ends the session', () => {
    const ES1 = {
      id: 'FS_97b70d6f',
      displayName: 'Kitchen ES1',
      model: 'Espresso Series 1',
      family: 'espresso' as const,
      supportsEspressoProfiles: true,
    };
    const connected: FellowConnectionStatus = {
      optedIn: true,
      connected: true,
      email: 'me@example.com',
      devices: [ES1],
    };

    // Fellow refuses the token on the next read; a password sign-in brings it back.
    function expiringServer(initial: FellowConnectionStatus) {
      let status = initial;
      const fetch = vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/fellow/status') return json(200, status);
        if (url.endsWith('/profiles/parsed')) {
          status = { ...status, expired: true };
          return json(424, {
            error: 'Your Fellow sign-in has expired.',
            code: FELLOW_SESSION_EXPIRED,
          });
        }
        if (url === '/api/fellow/connect' && init?.method === 'POST') {
          status = { ...connected, expired: undefined };
          return json(200, status);
        }
        return json(404, { error: `unexpected ${url}` });
      });
      vi.stubGlobal('fetch', fetch);
      return fetch;
    }

    it('asks for the password alone, keeping the account and its devices', async () => {
      expiringServer({ ...connected, expired: true });
      renderPage();

      expect(await screen.findByRole('heading', { name: 'Sign in again' })).toBeInTheDocument();
      expect(screen.getByLabelText(/fellow password/i)).toBeInTheDocument();
      expect(screen.queryByLabelText(/fellow email/i)).not.toBeInTheDocument();
      expect(screen.getByText('Kitchen ES1')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /profiles on this machine/i })).toBeNull();
    });

    it('signs back in with the stored email and drops the prompt', async () => {
      const fetch = expiringServer({ ...connected, expired: true });
      renderPage();

      fireEvent.change(await screen.findByLabelText(/fellow password/i), {
        target: { value: 'hunter2' },
      });
      fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));

      await waitFor(() =>
        expect(screen.queryByRole('heading', { name: 'Sign in again' })).not.toBeInTheDocument(),
      );
      const call = fetch.mock.calls.find(([url]) => url === '/api/fellow/connect');
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        email: 'me@example.com',
        password: 'hunter2',
      });
      expect(screen.getByRole('button', { name: /profiles on this machine/i })).toBeInTheDocument();
    });

    it('turns a refused read into the sign-in prompt rather than an error', async () => {
      expiringServer(connected);
      renderPage();

      fireEvent.click(await screen.findByRole('button', { name: /profiles on this machine/i }));

      expect(await screen.findByRole('heading', { name: 'Sign in again' })).toBeInTheDocument();
      expect(screen.queryByText('Your Fellow sign-in has expired.')).not.toBeInTheDocument();
    });
  });
});
