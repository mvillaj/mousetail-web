import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activeMachine, BUILT_IN_MACHINES, specToUserMachine, type Machine } from '@brewlab/shared';
import { ToastProvider } from '../../components/Toast';
import Machines from '../Machines';

const reload = vi.fn(async () => {});
let machines: Machine[] = [];

const viewer = { tempUnit: 'F' };
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ user: viewer }) }));
vi.mock('../../lib/machines', () => ({
  useMachines: () => ({ machines, active: activeMachine(machines), reload }),
}));

function fromCatalogue(specId: string, over: Partial<Machine>): Machine {
  const spec = BUILT_IN_MACHINES.find((s) => s.id === specId);
  if (!spec) throw new Error(`No spec ${specId}`);
  return {
    ...specToUserMachine(spec),
    id: 'mch_1',
    userId: 'usr_1',
    builtInId: spec.id,
    isDefault: false,
    notes: spec.notes ?? null,
    createdAt: '2026-10-01T00:00:00.000Z',
    ...over,
  };
}

const es1 = fromCatalogue('fellow-es1', { id: 'mch_es1', isDefault: true });
const generic = fromCatalogue('generic-espresso', { id: 'mch_generic' });

const card = (m: Machine) => {
  const el = screen.getByRole('heading', { level: 2, name: m.name }).closest('article');
  if (!el) throw new Error(`No card for ${m.name}`);
  return within(el);
};

const renderPage = () =>
  render(
    <ToastProvider>
      <Machines />
    </ToastProvider>,
  );

const openMenu = (m: Machine) =>
  userEvent.click(screen.getByRole('button', { name: `More for ${m.name}` }));

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  viewer.tempUnit = 'F';
  machines = [es1, generic];
  reload.mockClear();
  fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Machines', () => {
  it('marks only the default machine', () => {
    renderPage();
    expect(card(es1).getByText('Default machine')).toBeInTheDocument();
    expect(card(generic).queryByText('Default machine')).toBeNull();
  });

  it('labels each measurement', () => {
    renderPage();
    const reading = (label: string) => card(generic).getByText(label).nextElementSibling;
    expect(reading('Temperature range')).toHaveTextContent('176–221°F');
    expect(reading('Max pressure')).toHaveTextContent('15bar');
  });

  it('states what a machine supports, without claiming an account is connected', () => {
    renderPage();
    expect(card(es1).getByText('Pressure profiling')).toBeInTheDocument();
    expect(card(es1).getByText('Supports Fellow integration')).toBeInTheDocument();
    expect(card(generic).getByText('No pressure profiling')).toBeInTheDocument();
    expect(card(generic).queryByText(/Fellow integration/)).toBeNull();
    expect(screen.queryByText(/connected/i)).toBeNull();
  });

  it("leaves out the catalogue's note but keeps the owner's own", () => {
    machines = [es1, { ...generic, notes: 'Descaled in March' }];
    renderPage();
    expect(screen.queryByText(/ordered, timed phases/)).toBeNull();
    expect(card(generic).getByText('Descaled in March')).toBeInTheDocument();
  });

  it('makes another machine the default from its menu', async () => {
    renderPage();
    await openMenu(generic);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Make default' }));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/machines/mch_generic',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ isDefault: true }) }),
    );
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  });

  it('does not offer to make the default machine the default', async () => {
    renderPage();
    await openMenu(es1);
    expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Make default' })).toBeNull();
  });

  it('removes a machine once confirmed', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPage();
    await openMenu(generic);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining(generic.name));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/machines/mch_generic',
      expect.objectContaining({ method: 'DELETE' }),
    );
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  });

  it('keeps the machine when removal is not confirmed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderPage();
    await openMenu(generic);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('marks the machine the app falls back to when none is flagged', () => {
    machines = [{ ...es1, isDefault: false }, generic];
    renderPage();
    expect(card(es1).getByText('Default machine')).toBeInTheDocument();
    expect(card(generic).queryByText('Default machine')).toBeNull();
  });

  it.each([
    ['Remove', 'Machine not removed'],
    ['Make default', 'Default not changed'],
  ])('says so when %s fails', async (item, title) => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: 'The server fell over' }), { status: 500 }),
    );
    renderPage();
    await openMenu(generic);
    await userEvent.click(screen.getByRole('menuitem', { name: item }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(title);
    expect(alert).toHaveTextContent('The server fell over');
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('Add a machine', () => {
  const openCustom = async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Add machine' }));
    await userEvent.click(screen.getByRole('button', { name: 'Custom machine' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Gaggia Classic');
    return screen.getByRole('button', { name: 'Add to my bench' });
  };

  it('needs a temperature range that runs from low to high', async () => {
    const add = await openCustom();
    const min = screen.getByLabelText('Min temp (°F)');
    expect(add).toBeEnabled();
    await userEvent.clear(min);
    expect(add).toBeDisabled();
    await userEvent.type(min, '230');
    expect(add).toBeDisabled();
    expect(screen.getByText('The min temperature must be below the max.')).toBeInTheDocument();
  });

  it('takes and shows a range in Celsius for someone who reads it', async () => {
    viewer.tempUnit = 'C';
    const add = await openCustom();
    expect(card(generic).getByText('Temperature range').nextElementSibling).toHaveTextContent(
      '80–105°C',
    );
    const max = screen.getByLabelText('Max temp (°C)');
    expect(max).toHaveValue('105');
    await userEvent.clear(max);
    // Rounds to 80, the minimum.
    await userEvent.type(max, '80.1');
    expect(add).toBeDisabled();
    await userEvent.clear(max);
    await userEvent.type(max, '95.5');
    await userEvent.click(add);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).limits.tempC).toEqual({
      min: 80,
      max: 95.5,
    });
  });

  it('sends one request however often the button is pressed', async () => {
    fetchMock.mockReturnValue(new Promise<Response>(() => {}));
    const add = await openCustom();
    await userEvent.dblClick(add);
    expect(add).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('can be tried again after a failure', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: 'The server fell over' }), { status: 500 }),
    );
    const add = await openCustom();
    await userEvent.click(add);
    expect(await screen.findByText('The server fell over')).toBeInTheDocument();
    expect(add).toBeEnabled();
  });
});
