import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUILT_IN_MACHINES,
  GRINDERS_BY_ID,
  type BrewProfileRecord,
  type Coffee,
  type Grinder,
  type Machine,
  type Shot,
} from '@brewlab/shared';
import type { ScaleShot } from '../../lib/shotDetector';
import ShotLogForm from '../ShotLogForm';

const apiMock = vi.fn();
vi.mock('../../lib/api', () => ({ api: (...args: unknown[]) => apiMock(...args) }));

const viewer = { tempUnit: 'F' };
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ user: viewer }) }));

const es1Spec = BUILT_IN_MACHINES.find((m) => m.id === 'fellow-es1')!;
const genericSpec = BUILT_IN_MACHINES.find((m) => m.id === 'generic-espresso')!;

function machine(spec: typeof es1Spec): Machine {
  return {
    id: `mch_${spec.id}`,
    userId: 'usr_1',
    builtInId: spec.id,
    name: `${spec.brand} ${spec.model}`,
    capabilities: spec.capabilities,
    limits: spec.limits,
    isDefault: true,
    notes: null,
    createdAt: '2026-10-11T00:00:00Z',
  };
}

let current: Machine;
vi.mock('../../lib/machines', () => ({
  useMachines: () => ({
    machines: [current],
    active: current,
    capabilities: current.capabilities,
  }),
}));

function grinder(builtInId: string): Grinder {
  const spec = GRINDERS_BY_ID[builtInId];
  return {
    id: `grd_${builtInId}`,
    userId: 'usr_1',
    builtInId,
    name: `${spec.brand} ${spec.model}`,
    burrType: spec.burrType,
    scale: spec.scale,
    calibration: spec.calibration,
    isDefault: true,
    notes: null,
    createdAt: '2026-10-11T00:00:00Z',
  };
}
const opus2 = grinder('fellow-opus-2');

const profile = (id: string, name: string, doseG = 18): BrewProfileRecord =>
  ({
    id,
    userId: 'usr_1',
    name,
    description: null,
    isPublic: false,
    syncState: 'local',
    fellowProfileId: null,
    shareLink: null,
    lastPushedAt: null,
    machineState: null,
    machineCheckedAt: null,
    origin: 'local',
    sourceDeviceId: null,
    createdAt: '2026-10-11T00:00:00Z',
    updatedAt: '2026-10-11T00:00:00Z',
    profile: {
      id,
      name,
      doseG,
      ratio: 2,
      brewTempC: 93,
      stages: [
        {
          id: 's1',
          kind: 'preinfusion',
          durationS: 6,
          pressureBar: 3,
          endPressureBar: 3,
          flowLimitMlS: 3,
        },
        {
          id: 's2',
          kind: 'infusion',
          durationS: 24,
          pressureBar: 8,
          endPressureBar: 8,
          flowLimitMlS: 3,
        },
      ],
    },
  }) as BrewProfileRecord;

const noFreezer: Coffee['freezer'] = [];
const coffee = (id: string, name: string, finishedAt: string | null = null) =>
  ({ id, name, roaster: 'Sey', finishedAt, freezer: noFreezer }) as Coffee;

function renderForm({
  coffees = [] as Coffee[],
  grinders = [opus2],
  profiles = [profile('p1', 'Classic'), profile('p2', 'Gentle', 20)],
  basedOn = null as Shot | null,
  defaultCoffeeId = undefined as string | undefined,
} = {}) {
  const onSaved = vi.fn();
  render(
    <MemoryRouter>
      <ShotLogForm
        coffees={coffees}
        grinders={grinders}
        profiles={profiles}
        basedOn={basedOn}
        defaultCoffeeId={defaultCoffeeId}
        onSaved={onSaved}
      />
    </MemoryRouter>,
  );
  return onSaved;
}

const grindInput = () => screen.getByLabelText('Grind', { selector: 'input' });
const logButton = () => screen.getByRole('button', { name: 'Log shot' });
const body = () => apiMock.mock.calls[0][1].body as Record<string, unknown>;

beforeEach(() => {
  apiMock.mockReset();
  apiMock.mockResolvedValue({ shot: { id: 'sht_1' }, suggestion: {} });
  current = machine(es1Spec);
  viewer.tempUnit = 'F';
});

describe('ShotLogForm', () => {
  it('logs the measured time with the recipe from the chosen profile', async () => {
    const onSaved = renderForm();

    await userEvent.selectOptions(screen.getByLabelText('Profile'), 'p2');
    await userEvent.type(grindInput(), '3');
    await userEvent.type(screen.getByLabelText('Shot time (s)'), '31.5');
    await userEvent.click(screen.getByRole('radio', { name: 'A bit sour' }));
    await userEvent.click(screen.getByRole('button', { name: '4 stars' }));
    await userEvent.click(logButton());

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(apiMock.mock.calls[0][0]).toBe('/shots');
    expect(body()).toMatchObject({
      machineId: current.id,
      profileId: 'p2',
      grindSetting: 3,
      doseG: 20,
      yieldG: 40,
      shotTimeS: 31.5,
      // Read off the profile, never asked for.
      preInfusionS: 6,
      brewTempC: 93,
      tasteBalance: -1,
      rating: 4,
    });
  });

  it('asks for the time and yield on every shot instead of copying the last one', async () => {
    const last = {
      id: 'sht_0',
      profileId: 'p1',
      machineId: current.id,
      grinderId: opus2.id,
      grindSetting: 4,
      doseG: 18,
      yieldG: 38,
      shotTimeS: 27,
      brewTempC: 93,
      tasteBalance: 2,
    } as Shot;
    renderForm({ basedOn: last });

    expect(grindInput()).toHaveValue('4');
    expect(screen.getByLabelText('Yield (g)')).toHaveValue('');
    expect(screen.getByText(/What landed in the cup/)).toHaveTextContent('last 38');
    expect(screen.getByLabelText('Shot time (s)')).toHaveValue('');
    expect(screen.getByText(/last shot/)).toHaveTextContent('last shot 4');

    await userEvent.type(screen.getByLabelText('Yield (g)'), '37');
    await userEvent.click(logButton());
    expect(apiMock).not.toHaveBeenCalled();
    expect(screen.getByText('Type the time off your timer.')).toBeInTheDocument();
    expect(screen.getByLabelText('Shot time (s)')).toHaveFocus();
    expect(screen.getByLabelText('Shot time (s)')).toHaveAttribute('aria-invalid', 'true');
  });

  describe('with a shot from a scale', () => {
    const form = (scaleShot: ScaleShot | null) => (
      <MemoryRouter>
        <ShotLogForm
          coffees={[]}
          grinders={[opus2]}
          profiles={[profile('p1', 'Classic'), profile('p2', 'Gentle', 20)]}
          scaleShot={scaleShot}
          onSaved={vi.fn()}
        />
      </MemoryRouter>
    );
    const weighed = (yieldG: number, pourS: number, startedAt = 0) => ({
      yieldG,
      pourS,
      startedAt,
      weightsG: [0, yieldG / 2, yieldG],
    });
    const yieldInput = () => screen.getByLabelText('Yield (g)');
    const timeInput = () => screen.getByLabelText('Shot time (s)');

    it('fills in the yield, keeps it over the profile’s, and saves it', async () => {
      const { rerender } = render(form(null));
      expect(yieldInput()).toHaveValue('36');
      rerender(form(weighed(35.4, 21.7)));
      expect(yieldInput()).toHaveValue('35.4');
      expect(yieldInput()).toHaveAccessibleDescription(/From your scale · ratio/);
      await userEvent.selectOptions(screen.getByLabelText('Profile'), 'p2');
      expect(yieldInput()).toHaveValue('35.4');

      // The scale can't see the shot start, so the time is still asked for.
      expect(timeInput()).toHaveValue('');
      expect(timeInput()).toHaveAccessibleDescription(
        'Total time on your machine, including pre-infusion.',
      );
      await userEvent.click(logButton());
      expect(timeInput()).toHaveAccessibleDescription('Type the time your machine shows.');
      expect(apiMock).not.toHaveBeenCalled();
      await userEvent.type(timeInput(), '29');
      await userEvent.click(logButton());
      await waitFor(() => expect(apiMock).toHaveBeenCalled());
      expect(body()).toMatchObject({
        yieldG: 35.4,
        shotTimeS: 29,
        curve: { stepS: 0.25, pourS: 21.7, weightsG: [0, 17.7, 35.4] },
      });
    });

    it('never overwrites a typed yield', async () => {
      const { rerender } = render(form(null));
      await userEvent.clear(yieldInput());
      await userEvent.type(yieldInput(), '40');
      rerender(form(weighed(35.4, 21.7)));
      expect(yieldInput()).toHaveValue('40');
      expect(yieldInput()).not.toHaveAccessibleDescription(/From your scale/);
    });

    it('reads a decimal comma in the time and in a corrected yield', async () => {
      const { rerender } = render(form(weighed(35.4, 21.7, 1)));
      await userEvent.type(timeInput(), '28,5');
      await userEvent.clear(yieldInput());
      await userEvent.type(yieldInput(), '36,2');
      rerender(form(weighed(35.6, 21.7, 1)));
      expect(yieldInput()).toHaveValue('36,2');
      await userEvent.click(logButton());
      await waitFor(() => expect(apiMock).toHaveBeenCalled());
      expect(body()).toMatchObject({ yieldG: 36.2, shotTimeS: 28.5 });
    });

    it('takes a later pour until the time is in, and then only late drips', async () => {
      const { rerender } = render(form(weighed(18, 9, 1)));
      rerender(form(weighed(36, 22, 2)));
      expect(yieldInput()).toHaveValue('36');
      await userEvent.type(timeInput(), '29');
      rerender(form(weighed(150, 18, 3)));
      expect(yieldInput()).toHaveValue('36');
      // Retyping the time empties it for a moment.
      await userEvent.clear(timeInput());
      expect(yieldInput()).toHaveValue('36');
      rerender(form(weighed(36.6, 22, 2)));
      expect(yieldInput()).toHaveValue('36.6');
    });

    it.each([
      { why: 'a yield corrected a little', typed: '37', kept: true },
      { why: 'a yield from another cup', typed: '40', kept: false },
    ])('saves the curve with $why: $kept', async ({ typed, kept }) => {
      render(form(weighed(35.4, 21.7)));
      await userEvent.clear(yieldInput());
      await userEvent.type(yieldInput(), typed);
      await userEvent.type(timeInput(), '29');
      await userEvent.click(logButton());
      await waitFor(() => expect(apiMock).toHaveBeenCalled());
      expect(body().curve != null).toBe(kept);
    });

    it('saves a pour of over three minutes without its curve', async () => {
      render(form({ ...weighed(36, 170), weightsG: Array<number>(722).fill(1) }));
      await userEvent.type(timeInput(), '200');
      await userEvent.click(logButton());
      await waitFor(() => expect(apiMock).toHaveBeenCalled());
      expect(body()).toMatchObject({ yieldG: 36, shotTimeS: 200 });
      expect(body().curve).toBeUndefined();
    });

    it('keeps a corrected yield over a new profile and a later pour', async () => {
      const { rerender } = render(form(weighed(35.4, 21.7, 1)));
      await userEvent.clear(yieldInput());
      await userEvent.type(yieldInput(), '36');
      await userEvent.selectOptions(screen.getByLabelText('Profile'), 'p2');
      expect(yieldInput()).toHaveValue('36');
      rerender(form(weighed(150, 18, 2)));
      await userEvent.type(timeInput(), '29');
      await userEvent.click(logButton());
      await waitFor(() => expect(apiMock).toHaveBeenCalled());
      // The curve is still the corrected shot's, not the later pour's.
      expect(body()).toMatchObject({ yieldG: 36, curve: { weightsG: [0, 17.7, 35.4] } });
    });

    it('fills in over a target that a new profile put there', async () => {
      const { rerender } = render(form(null));
      await userEvent.clear(yieldInput());
      await userEvent.type(yieldInput(), '41');
      await userEvent.selectOptions(screen.getByLabelText('Profile'), 'p2');
      expect(yieldInput()).not.toHaveValue('41');
      rerender(form(weighed(33.2, 21)));
      expect(yieldInput()).toHaveValue('33.2');
    });

    it('questions a time shorter than the pour, but not one that only rounds down', async () => {
      render(form(weighed(36, 21.7)));
      await userEvent.type(timeInput(), '21');
      expect(timeInput()).toHaveAccessibleDescription(/^Total time on your machine/);
      await userEvent.clear(timeInput());
      await userEvent.type(timeInput(), '19');
      expect(timeInput()).toHaveAccessibleDescription(/22 s of pour, so this looks short/);
      expect(logButton()).toBeEnabled();
    });
  });

  it('folds the coffee into the recipe when following a shot', () => {
    renderForm({
      coffees: [coffee('cof_open', 'Open Peru')],
      basedOn: { id: 'sht_0', coffeeId: 'cof_open', profileId: 'p1', doseG: 18 } as Shot,
    });
    const recipe = screen.getByText('Recipe').closest('details')!;
    expect(recipe).toContainElement(screen.getByLabelText('Coffee'));
    expect(recipe).toHaveTextContent('Classic · 18 g in');
  });

  it('folds a copied recipe into one line, and opens it for a first shot', () => {
    renderForm({ basedOn: { id: 'sht_0', profileId: 'p1', doseG: 18 } as Shot });
    const recipe = screen.getByText('Recipe').closest('details')!;
    expect(recipe).not.toHaveAttribute('open');
    expect(recipe).toHaveTextContent('Classic · 18 g in · 199 °F');
  });

  it('takes a half degree in Celsius, within the machine’s own range', async () => {
    viewer.tempUnit = 'C';
    renderForm();
    const temp = screen.getByLabelText('Temperature (°C)');
    expect(temp).toHaveValue('93');
    expect(screen.getByText('50–94 °C on this machine')).toBeInTheDocument();
    await userEvent.clear(temp);
    await userEvent.type(temp, '92.5');
    expect(screen.getByText('Recipe').closest('details')).toHaveTextContent('92.5 °C');
    await userEvent.type(screen.getByLabelText('Shot time (s)'), '28');
    await userEvent.click(logButton());
    await waitFor(() => expect(apiMock).toHaveBeenCalled());
    expect(body()).toMatchObject({ brewTempC: 92.5 });
  });

  it('saves a temperature that reads as the limit at the limit itself', async () => {
    // 92.9 °C reads 199 °F, as the profile's 93 °C does.
    current = { ...current, limits: { ...current.limits, tempC: { min: 50, max: 92.9 } } };
    renderForm();
    expect(screen.getByLabelText('Temperature (°F)')).toHaveValue('199');
    await userEvent.type(screen.getByLabelText('Shot time (s)'), '28');
    await userEvent.click(logButton());
    await waitFor(() => expect(apiMock).toHaveBeenCalled());
    expect(body()).toMatchObject({ brewTempC: 92.9 });
  });

  it('has no profile or pre-infusion on a machine without profiles', async () => {
    current = machine(genericSpec);
    const onSaved = renderForm();

    expect(screen.queryByLabelText('Profile')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/pre-infusion/i)).not.toBeInTheDocument();
    expect(screen.getByText('Recipe').closest('details')).toHaveAttribute('open');

    await userEvent.type(screen.getByLabelText('Shot time (s)'), '28');
    await userEvent.click(logButton());
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(body()).toMatchObject({ profileId: null, preInfusionS: null, doseG: 18, yieldG: 36 });
  });

  it('points to profiles when a profiling machine has none', () => {
    renderForm({ profiles: [] });
    expect(screen.getByRole('link', { name: /make or import one/i })).toHaveAttribute(
      'href',
      '/profiles',
    );
    expect(logButton()).toBeEnabled();
  });

  it('shows the micron estimate and blocks a setting past the end of the dial', async () => {
    renderForm();
    await userEvent.type(grindInput(), '1');
    expect(screen.getByText(/About 300 µm/)).toBeInTheDocument();
    expect(logButton()).toBeEnabled();

    await userEvent.clear(grindInput());
    await userEvent.type(grindInput(), '12');
    expect(screen.getByText('Fellow Opus 2 goes from 0 to 10')).toBeInTheDocument();
    expect(grindInput()).toHaveAttribute('aria-invalid', 'true');
    expect(logButton()).toBeDisabled();
  });

  it('blocks a half click on a clicked dial', async () => {
    renderForm({ grinders: [grinder('fellow-opus')] });
    await userEvent.type(grindInput(), '4.5');
    expect(screen.getByText('Fellow Opus moves in steps of 1')).toBeInTheDocument();
  });

  it('saves a correction whose untouched grind is no longer on the dial, but checks a new one', async () => {
    const editing: Shot = {
      id: 'sht_1',
      userId: 'usr_1',
      grinderId: opus2.id,
      machineId: current.id,
      coffeeId: null,
      profileId: null,
      brewedAt: '2026-12-01T08:00:00.000Z',
      grindSetting: 40.5,
      grindMicrons: 440,
      doseG: 18,
      yieldG: 36,
      shotTimeS: 30,
      preInfusionS: null,
      brewTempC: 93,
      peakPressureBar: null,
      basket: null,
      wdt: true,
      rating: null,
      tasteBalance: null,
      flavourNotes: [],
      notes: null,
      milkDrink: null,
      latteArt: null,
      photoUrl: null,
      createdAt: '2026-12-01T08:00:00.000Z',
    };
    render(
      <MemoryRouter>
        <ShotLogForm
          coffees={[]}
          grinders={[opus2]}
          profiles={[]}
          editing={editing}
          onSaved={vi.fn()}
        />
      </MemoryRouter>,
    );
    const save = screen.getByRole('button', { name: 'Save changes' });
    expect(screen.getByText(/About 440 µm/)).toBeInTheDocument();
    expect(grindInput()).toBeValid();
    expect(save).toBeEnabled();

    await userEvent.clear(grindInput());
    await userEvent.type(grindInput(), '41');
    expect(screen.getByText('Fellow Opus 2 goes from 0 to 10')).toBeInTheDocument();
    expect(save).toBeDisabled();

    await userEvent.clear(grindInput());
    await userEvent.type(grindInput(), '40.5');
    await userEvent.click(save);
    await waitFor(() => expect(apiMock).toHaveBeenCalled());
    expect(body()).toMatchObject({ grindSetting: 40.5 });
  });

  it('nudges and slides the grind setting', async () => {
    renderForm();
    await userEvent.click(screen.getByRole('button', { name: 'Raise the setting' }));
    expect(grindInput()).toHaveValue('5');
    await userEvent.click(screen.getByRole('button', { name: 'Raise the setting' }));
    expect(grindInput()).toHaveValue('5.1');
    await userEvent.click(screen.getByRole('button', { name: 'Lower the setting' }));
    expect(grindInput()).toHaveValue('5');

    fireEvent.change(screen.getByRole('slider', { name: /finer and coarser/i }), {
      target: { value: '2' },
    });
    expect(grindInput()).toHaveValue('2');
  });

  it('keeps typed decimals when a stepless setting is nudged, and stops at the end of the dial', async () => {
    renderForm();
    const raise = screen.getByRole('button', { name: 'Raise the setting' });
    await userEvent.type(grindInput(), '1.25');
    await userEvent.click(raise);
    expect(grindInput()).toHaveValue('1.35');
    await userEvent.click(screen.getByRole('button', { name: 'Lower the setting' }));
    expect(grindInput()).toHaveValue('1.25');

    await userEvent.clear(grindInput());
    await userEvent.type(grindInput(), '9.95');
    await userEvent.click(raise);
    expect(grindInput()).toHaveValue('10');
  });

  it('says a stepless grinder takes any number', () => {
    renderForm();
    expect(screen.getByText('Fellow Opus 2 · stepless')).toBeInTheDocument();
    expect(grindInput()).toHaveAccessibleDescription(/any number from 0 to 10/);
  });

  it('does not call a clicked grinder stepless', () => {
    renderForm({ grinders: [grinder('fellow-opus')] });
    expect(screen.getByText('Fellow Opus')).toBeInTheDocument();
    expect(grindInput()).toHaveAccessibleDescription("Skip this if you don't know.");
  });

  it('picks the lowest setting from an empty dial', async () => {
    renderForm();
    expect(grindInput()).toHaveValue('');
    const slider = screen.getByRole('slider', { name: /finer and coarser/i });
    await userEvent.click(slider);
    expect(grindInput()).toHaveValue('0');

    await userEvent.clear(grindInput());
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(grindInput()).toHaveValue('0');
  });

  it('logs decimals typed with a comma', async () => {
    apiMock.mockResolvedValue({ shot: { id: 'sht_1' }, suggestion: null });
    renderForm();
    for (const [label, typed] of [
      ['Shot time (s)', '27,5'],
      ['Yield (g)', '36,4'],
      ['Dose (g)', '18,3'],
    ]) {
      await userEvent.clear(screen.getByLabelText(label));
      await userEvent.type(screen.getByLabelText(label), typed);
    }
    await userEvent.type(grindInput(), '4,5');
    await userEvent.click(logButton());
    await waitFor(() => expect(apiMock).toHaveBeenCalled());
    expect(apiMock.mock.calls[0][1].body).toMatchObject({
      shotTimeS: 27.5,
      yieldG: 36.4,
      doseG: 18.3,
      grindSetting: 4.5,
    });
  });

  it('unfolds the recipe when a field in it stops the save', async () => {
    renderForm({ basedOn: { id: 'sht_0', profileId: 'p1', doseG: 18 } as Shot });
    const recipe = screen.getByText('Recipe').closest('details')!;
    fireEvent.change(screen.getByLabelText('Dose (g)'), { target: { value: '' } });
    expect(recipe).not.toHaveAttribute('open');

    await userEvent.type(screen.getByLabelText('Shot time (s)'), '27');
    await userEvent.click(logButton());
    expect(apiMock).not.toHaveBeenCalled();
    expect(recipe).toHaveAttribute('open');
  });

  it('asks before leaving once only the recipe has changed', () => {
    renderForm({ basedOn: { id: 'sht_0', profileId: 'p1', doseG: 18 } as Shot });
    const leave = () => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(leave()).toBe(false);
    fireEvent.change(screen.getByLabelText('Dose (g)'), { target: { value: '19' } });
    expect(leave()).toBe(true);
  });

  it('shows what was written in the folded notes row', async () => {
    renderForm();
    const row = screen.getByText('Notes', { selector: '.shot-log-more-title' }).closest('details')!;
    expect(row).toHaveTextContent('Flavours, and what you changed');

    await userEvent.type(screen.getByLabelText('Flavour notes'), 'peach, jasmine');
    await userEvent.type(
      screen.getByLabelText('Notes', { selector: 'textarea' }),
      'One step finer.',
    );
    expect(row.querySelector('summary')).toHaveTextContent('peach, jasmine · One step finer.');
  });

  it('lets a taste be picked and taken back', async () => {
    renderForm();
    const sour = screen.getByRole('radio', { name: 'Sour' });
    await userEvent.click(sour);
    expect(sour).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(sour);
    expect(sour).toHaveAttribute('aria-checked', 'false');
  });

  it('offers only open bags, and starts on the newest of them', () => {
    renderForm({
      coffees: [
        coffee('cof_done', 'Finished Kenya', '2026-11-30'),
        coffee('cof_open', 'Open Peru'),
      ],
    });
    const names = screen.getAllByRole('option').map((o) => o.textContent);
    expect(names).toContain('Open Peru · Sey');
    expect(names).not.toContain('Finished Kenya · Sey');
    expect(screen.getByLabelText('Coffee')).toHaveValue('cof_open');
  });

  it('keeps a finished bag when the form was opened on it', () => {
    renderForm({
      coffees: [
        coffee('cof_done', 'Finished Kenya', '2026-11-30'),
        coffee('cof_open', 'Open Peru'),
      ],
      defaultCoffeeId: 'cof_done',
    });
    expect(screen.getByLabelText('Coffee')).toHaveValue('cof_done');
  });
});
