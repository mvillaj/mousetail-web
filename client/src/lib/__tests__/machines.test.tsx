import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lastCapabilities } from '../lastCapabilities';
import { MachineProvider, useMachines } from '../machines';

let currentUser: { id: string } | null = null;
let initialMachines: unknown[] | null = null;
vi.mock('../auth', () => ({
  useAuth: () => ({ user: currentUser, accountId: 'ada', initialMachines }),
}));

function Probe() {
  const { ready, capabilities, reload } = useMachines();
  return (
    <>
      <div data-testid="probe">{ready ? `ready:${capabilities.cloud}` : 'loading'}</div>
      <button onClick={() => void reload()}>Reload</button>
    </>
  );
}

const es1 = {
  id: 'mac_1',
  userId: 'usr_1',
  builtInId: 'fellow-es1',
  name: 'ES1',
  capabilities: { profiling: 'pressure', cloud: 'fellow' },
  limits: {},
  isDefault: true,
  notes: null,
  createdAt: '2026-10-11T00:00:00Z',
};

afterEach(() => {
  vi.unstubAllGlobals();
  currentUser = null;
  initialMachines = null;
});

describe('MachineProvider', () => {
  // A ready state from the signed-out pass must not carry over before the bench loads.
  it('is not ready for a newly signed-in user until their bench has loaded', async () => {
    let resolve: ((r: Response) => void) | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((r) => (resolve = r))),
    );

    const { rerender } = render(
      <MachineProvider>
        <Probe />
      </MachineProvider>,
    );
    expect(await screen.findByText('ready:null')).toBeInTheDocument();

    currentUser = { id: 'usr_1' };
    rerender(
      <MachineProvider>
        <Probe />
      </MachineProvider>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('loading');

    await waitFor(() => expect(resolve).toBeDefined());
    expect(screen.getByTestId('probe')).toHaveTextContent('loading');
    await act(async () => resolve!(new Response(JSON.stringify([es1]), { status: 200 })));
    expect(screen.getByTestId('probe')).toHaveTextContent('ready:fellow');
  });

  // /auth/me already carries the bench, so no second request.
  it('starts from the bench /auth/me sent instead of fetching it again', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    currentUser = { id: 'usr_1' };
    initialMachines = [es1];

    render(
      <MachineProvider>
        <Probe />
      </MachineProvider>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('ready:fellow');
    expect(fetch).not.toHaveBeenCalled();
  });

  // So the next load draws the menu this bench gives, even when it changed since /auth/me.
  it('remembers what the default machine can do as the bench changes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('[]', { status: 200 })),
    );
    currentUser = { id: 'usr_1' };
    initialMachines = [es1];
    render(
      <MachineProvider>
        <Probe />
      </MachineProvider>,
    );
    expect(lastCapabilities('ada')).toEqual({ profiling: 'pressure', cloud: 'fellow' });
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() =>
      expect(lastCapabilities('ada')).toEqual({ profiling: 'none', cloud: null }),
    );
  });

  it('ignores an answer for the last account once another has signed in', async () => {
    let answer: (response: Response) => void = () => {};
    const fetch = vi.fn(() => new Promise<Response>((resolve) => (answer = resolve)));
    vi.stubGlobal('fetch', fetch);
    const bench = () => (
      <MachineProvider>
        <Probe />
      </MachineProvider>
    );
    currentUser = { id: 'usr_1' };
    initialMachines = [];
    const { rerender } = render(bench());
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(fetch).toHaveBeenCalled());

    currentUser = { id: 'usr_2' };
    initialMachines = [es1];
    rerender(bench());
    expect(screen.getByTestId('probe')).toHaveTextContent('ready:fellow');
    await act(async () => {
      answer(new Response('[]', { status: 200 }));
      await new Promise((done) => setTimeout(done));
    });
    expect(screen.getByTestId('probe')).toHaveTextContent('ready:fellow');
    expect(lastCapabilities('ada')).toEqual({ profiling: 'pressure', cloud: 'fellow' });
  });
});
