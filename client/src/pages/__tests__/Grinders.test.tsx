import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LazyMotion, domAnimation } from 'motion/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GRINDERS_BY_ID, specToUserGrinder, type Grinder } from '@brewlab/shared';
import { ToastProvider } from '../../components/Toast';
import Grinders from '../Grinders';

const renderPage = () =>
  render(
    <MemoryRouter>
      <ToastProvider>
        <Grinders />
      </ToastProvider>
    </MemoryRouter>,
  );

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Grinders loading', () => {
  it('does not call the list empty before the grinders arrive', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
    renderPage();
    expect(screen.queryByText('No grinders yet')).toBeNull();
  });

  it('says the list is empty once the server says so', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('[]', { status: 200 })),
    );
    renderPage();
    expect(await screen.findByText('No grinders yet')).toBeTruthy();
  });

  it('says why when the grinders could not be loaded', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: 'The server fell over' }), { status: 500 }),
      ),
    );
    renderPage();
    expect(
      await screen.findByText(/Couldn't load your grinders: The server fell over/),
    ).toBeTruthy();
    expect(screen.queryByText('No grinders yet')).toBeNull();
  });
});

describe('Grinder cards', () => {
  function fromCatalogue(specId: string, over: Partial<Grinder>): Grinder {
    const spec = GRINDERS_BY_ID[specId];
    return {
      ...specToUserGrinder(spec),
      id: 'grd_1',
      userId: 'usr_1',
      builtInId: spec.id,
      burrType: spec.burrType,
      isDefault: false,
      notes: spec.notes ?? null,
      createdAt: '2026-10-01T00:00:00.000Z',
      ...over,
    };
  }
  const opus2 = fromCatalogue('fellow-opus-2', { id: 'grd_opus2', isDefault: true });
  const k6 = fromCatalogue('kingrinder-k6', { id: 'grd_k6' });

  let grinders: Grinder[];
  let failWrites: boolean;
  const answer = async (_url: string, init?: RequestInit) => {
    if (!init?.method || init.method === 'GET') {
      return new Response(JSON.stringify(grinders), { status: 200 });
    }
    return failWrites
      ? new Response(JSON.stringify({ error: 'The server fell over' }), { status: 500 })
      : new Response(null, { status: 204 });
  };
  const fetchMock = vi.fn(answer);
  const writes = () =>
    fetchMock.mock.calls.filter(
      ([, init]) => init?.method === 'DELETE' || init?.method === 'PATCH',
    );

  beforeEach(() => {
    grinders = [opus2, k6];
    failWrites = false;
    fetchMock.mockReset().mockImplementation(answer);
    vi.stubGlobal('fetch', fetchMock);
  });

  const card = async (g: Grinder) => {
    const el = (await screen.findByRole('heading', { level: 2, name: g.name })).closest('article');
    if (!el) throw new Error(`No card for ${g.name}`);
    return within(el);
  };
  const choose = async (g: Grinder, item: string) => {
    await userEvent.click(await screen.findByRole('button', { name: `More for ${g.name}` }));
    await userEvent.click(screen.getByRole('menuitem', { name: item }));
  };

  it('describes the grinder and its micron model', async () => {
    renderPage();
    const opus = await card(opus2);
    expect(opus.getByText('conical burrs · 48 mm · 0–10 dial')).toBeInTheDocument();
    expect(opus.getByText('Estimated')).toBeInTheDocument();
    expect(opus.getByText('Per dial unit').nextElementSibling).toHaveTextContent('100µm');
    expect(opus.getByText('Offset').nextElementSibling).toHaveTextContent('200µm');
    const espresso = opus.getByText('Espresso range').nextElementSibling;
    expect(espresso).toHaveTextContent('0–2dial');
    expect(espresso?.nextElementSibling).toHaveTextContent('200–400 µm');
    expect((await card(k6)).getByText('Community')).toBeInTheDocument();
  });

  it("shortens the catalogue's note but keeps the owner's own", async () => {
    grinders = [opus2, { ...k6, notes: '16 µm per click, burrs changed in March' }];
    renderPage();
    const opus = await card(opus2);
    expect(opus.getByText(/unlike the original Opus/)).toBeInTheDocument();
    expect(opus.queryByText(/with new 48 mm burrs/)).toBeNull();
    expect(
      (await card(k6)).getByText('16 µm per click, burrs changed in March'),
    ).toBeInTheDocument();
  });

  it('rounds a calibration that does not divide evenly', async () => {
    grinders = [
      { ...k6, calibration: { umPerUnit: 100 / 3, interceptUm: 550 / 3, source: 'measured' } },
    ];
    renderPage();
    const k = await card(k6);
    expect(k.getByText('Per dial unit').nextElementSibling).toHaveTextContent('33.33µm');
    expect(k.getByText('Offset').nextElementSibling).toHaveTextContent('183µm');
  });

  it('shows a custom grinder without a burr size or espresso range', async () => {
    const custom = { ...k6, builtInId: null, name: 'Shop grinder', burrType: null, notes: null };
    grinders = [custom];
    renderPage();
    const shop = await card(custom);
    expect(shop.getByText('unknown burrs · 0–240 clicks')).toBeInTheDocument();
    expect(shop.queryByText('Espresso range')).toBeNull();
  });

  it('translates a setting, as sure as the weaker of the two calibrations', async () => {
    renderPage();
    const translator = within(await screen.findByRole('region', { name: 'Grind translator' }));
    expect(translator.getByText('clicks on the Kingrinder K6')).toBeInTheDocument();
    expect(translator.getByText(/≈ 600 µm/)).toHaveTextContent(
      '≈ 600 µm · Medium (pour over) · Estimated',
    );
  });

  it('marks only the default grinder', async () => {
    renderPage();
    expect((await card(opus2)).getByText('Default grinder')).toBeInTheDocument();
    expect((await card(k6)).queryByText('Default grinder')).toBeNull();
  });

  it('marks the grinder new shots fall back to when none is flagged', async () => {
    grinders = [{ ...opus2, isDefault: false }, k6];
    renderPage();
    expect((await card(opus2)).getByText('Default grinder')).toBeInTheDocument();
    expect((await card(k6)).queryByText('Default grinder')).toBeNull();
  });

  it('makes another grinder the default from its menu', async () => {
    renderPage();
    await choose(k6, 'Make default');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/grinders/grd_k6',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ isDefault: true }) }),
    );
  });

  it('removes a grinder once confirmed, then refreshes the list', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPage();
    await card(k6);
    grinders = [opus2];
    await choose(k6, 'Remove');
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining(k6.name));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/grinders/grd_k6',
      expect.objectContaining({ method: 'DELETE' }),
    );
    await waitFor(() => expect(screen.queryByRole('heading', { name: k6.name })).toBeNull());
  });

  it('keeps the grinder when removal is not confirmed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderPage();
    await choose(k6, 'Remove');
    expect(writes()).toHaveLength(0);
  });

  it.each([
    ['Remove', 'Grinder not removed'],
    ['Make default', 'Default not changed'],
  ])('says so when %s fails', async (item, title) => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    failWrites = true;
    renderPage();
    await choose(k6, item);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(title);
    expect(alert).toHaveTextContent('The server fell over');
  });

  it('saves a calibration for the grinder it was opened from', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: `Calibrate ${k6.name}` }));
    const dialog = within(screen.getByRole('dialog', { name: `Calibrate ${k6.name}` }));
    await userEvent.click(dialog.getByRole('button', { name: 'Save calibration' }));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/grinders/grd_k6',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({
          calibration: { umPerUnit: 25, interceptUm: 200, source: 'measured' },
        }),
      }),
    );
  });

  it('opens on reference points that are on the dial, however large its step', async () => {
    const scale = { kind: 'stepless', min: 0, max: 40, step: 5, unitLabel: 'marks' } as const;
    grinders = [{ ...k6, builtInId: null, scale }];
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: `Calibrate ${k6.name}` }));
    expect(screen.getByLabelText('Reference point A — setting')).toHaveValue('10');
    expect(screen.getByLabelText('Reference point B — setting')).toHaveValue('40');
  });

  it('shows the old value rounded, and saves only two filled, different points', async () => {
    grinders = [
      { ...k6, calibration: { umPerUnit: 100 / 3, interceptUm: 550 / 3, source: 'measured' } },
    ];
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: `Calibrate ${k6.name}` }));
    const dialog = within(screen.getByRole('dialog', { name: `Calibrate ${k6.name}` }));
    const saveButton = dialog.getByRole('button', { name: 'Save calibration' });
    const lastSize = dialog.getAllByLabelText('behaves like (µm)')[1];
    expect(dialog.getByText('33.33 µm')).toBeInTheDocument();
    expect(saveButton).toBeEnabled();
    await userEvent.clear(lastSize);
    expect(saveButton).toBeDisabled();
    await userEvent.type(lastSize, '250');
    expect(saveButton).toBeDisabled();
    await userEvent.clear(lastSize);
    await userEvent.type(lastSize, '500');
    expect(saveButton).toBeEnabled();
  });

  it('asks which number "1,000" µm is, and saves nothing until it is retyped', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: `Calibrate ${k6.name}` }));
    const dialog = within(screen.getByRole('dialog', { name: `Calibrate ${k6.name}` }));
    const saveButton = dialog.getByRole('button', { name: 'Save calibration' });
    const lastSize = dialog.getAllByLabelText('behaves like (µm)')[1];
    await userEvent.clear(lastSize);
    await userEvent.type(lastSize, '1,000');
    await userEvent.tab();
    expect(lastSize).toHaveValue('1,000');
    expect(lastSize).toBeInvalid();
    expect(dialog.getByText(/Type 1000 or 1\.000/)).toBeInTheDocument();
    expect(saveButton).toBeDisabled();

    await userEvent.clear(lastSize);
    await userEvent.type(lastSize, '1000');
    expect(dialog.queryByText(/Type 1000 or/)).toBeNull();
    expect(saveButton).toBeEnabled();
  });

  it('translates to a grinder still on the shelf once the picked one is removed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const opus = fromCatalogue('fellow-opus', { id: 'grd_opus' });
    grinders = [opus2, k6, opus];
    renderPage();
    await userEvent.selectOptions(await screen.findByLabelText('To'), k6.name);
    grinders = [opus2, opus];
    await choose(k6, 'Remove');
    expect(await screen.findByText('clicks on the Fellow Opus')).toBeInTheDocument();
  });

  it('gives no translation for a blank setting', async () => {
    renderPage();
    await userEvent.clear(await screen.findByLabelText('Setting (dial)'));
    expect(screen.queryByText('clicks on the Kingrinder K6')).toBeNull();
  });

  it('says when the dial does not reach a setting, rather than translating it', async () => {
    renderPage();
    const setting = await screen.findByLabelText('Setting (dial)');
    await userEvent.clear(setting);
    await userEvent.type(setting, '100');
    expect(screen.getByText('Fellow Opus 2 goes from 0 to 10')).toBeInTheDocument();
    expect(screen.queryByText('clicks on the Kingrinder K6')).toBeNull();
  });

  it('says so when the list cannot be refreshed after a change', async () => {
    renderPage();
    await card(k6);
    fetchMock.mockImplementation(async (_url, init) =>
      init?.method === 'PATCH'
        ? new Response(null, { status: 204 })
        : new Response(JSON.stringify({ error: 'The server fell over' }), { status: 500 }),
    );
    await choose(k6, 'Make default');
    expect(await screen.findByText(/Couldn't refresh your grinders/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: k6.name })).toBeInTheDocument();
  });

  describe('adding one', () => {
    const openAdd = async () => {
      renderPage();
      await userEvent.click(screen.getByRole('button', { name: 'Add grinder' }));
      return screen.getByRole('button', { name: 'Add to my shelf' });
    };

    it('sends one request however often the button is pressed', async () => {
      const add = await openAdd();
      fetchMock.mockReturnValue(new Promise<Response>(() => {}));
      await userEvent.dblClick(add);
      expect(add).toBeDisabled();
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
    });

    it('can be tried again after a failure', async () => {
      failWrites = true;
      const add = await openAdd();
      await userEvent.click(add);
      expect(await screen.findByText('The server fell over')).toBeInTheDocument();
      expect(add).toBeEnabled();
    });

    it('a late save leaves an Add dialog opened since then open', async () => {
      const add = await openAdd();
      let finish = () => {};
      fetchMock.mockImplementation((url, init) =>
        init?.method === 'POST'
          ? new Promise((resolve) => {
              finish = () => resolve(new Response('{}', { status: 201 }));
            })
          : answer(url, init),
      );
      await userEvent.click(add);
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await userEvent.click(screen.getByRole('button', { name: 'Add grinder' }));
      finish();
      // Long enough for a wrongly closed dialog to be gone.
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(screen.getByRole('dialog', { name: 'Add a grinder' })).toBeInTheDocument();
    });

    it('needs a name and a dial that runs from low to high', async () => {
      const add = await openAdd();
      await userEvent.click(screen.getByRole('button', { name: 'Custom grinder' }));
      expect(add).toBeDisabled();
      await userEvent.type(screen.getByLabelText('Name'), 'Shop grinder');
      expect(add).toBeEnabled();
      const max = screen.getByLabelText('Max');
      await userEvent.clear(max);
      expect(add).toBeDisabled();
      await userEvent.type(max, '0');
      expect(add).toBeDisabled();
      expect(screen.getByText('The min must be below the max.')).toBeInTheDocument();
    });

    const saved = () => {
      const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
      return JSON.parse(String(post?.[1]?.body));
    };

    it('saves a custom grinder as stepped with unknown burrs unless told otherwise', async () => {
      const add = await openAdd();
      await userEvent.click(screen.getByRole('button', { name: 'Custom grinder' }));
      await userEvent.type(screen.getByLabelText('Name'), 'Shop grinder');
      await userEvent.click(add);
      expect(saved()).toMatchObject({ burrType: 'unknown', scale: { kind: 'stepped', step: 1 } });
    });

    it('saves a stepless conical grinder, warning that burr travel is not grind size', async () => {
      const add = await openAdd();
      await userEvent.click(screen.getByRole('button', { name: 'Custom grinder' }));
      await userEvent.type(screen.getByLabelText('Name'), 'Shop grinder');
      expect(screen.getByLabelText('µm per dial unit')).not.toHaveAccessibleDescription(
        /burr travel/,
      );
      await userEvent.click(screen.getByRole('button', { name: 'Stepless' }));
      await userEvent.click(screen.getByRole('button', { name: 'Conical' }));
      expect(screen.getByLabelText('µm per dial unit')).toHaveAccessibleDescription(/burr travel/);
      await userEvent.click(add);
      expect(saved()).toMatchObject({ burrType: 'conical', scale: { kind: 'stepless' } });
    });
  });

  describe('editing one', () => {
    const scale = { kind: 'clicks', min: 0, max: 85, step: 1, unitLabel: 'marks' } as const;
    const shop: Grinder = {
      ...k6,
      id: 'grd_shop',
      builtInId: null,
      name: 'Shop grinder',
      burrType: null,
      scale,
      calibration: { umPerUnit: 100 / 3, interceptUm: 550 / 3, source: 'measured' },
      notes: null,
    };

    const openEdit = async (calibration = shop.calibration) => {
      grinders = [opus2, { ...shop, calibration }];
      renderPage();
      await choose(shop, 'Edit');
      return within(screen.getByRole('dialog', { name: 'Edit Shop grinder' }));
    };
    const retype = async (field: HTMLElement, text: string) => {
      await userEvent.clear(field);
      await userEvent.type(field, text);
    };
    const saved = () => {
      const [url, init] = writes()[0];
      return { url, body: JSON.parse(String(init?.body)) };
    };

    it('opens with what was saved, and changes the dial without touching the calibration', async () => {
      const dialog = await openEdit();
      expect(dialog.getByLabelText('Name')).toHaveValue('Shop grinder');
      expect(dialog.getByLabelText('Unit label')).toHaveValue('marks');
      expect(dialog.getByLabelText('Max')).toHaveValue('85');
      expect(dialog.getByLabelText('µm per dial unit')).toHaveValue('33.33');
      expect(dialog.getByRole('button', { name: 'Stepped' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await userEvent.click(dialog.getByRole('button', { name: 'Stepless' }));
      await userEvent.click(dialog.getByRole('button', { name: 'Conical' }));
      await userEvent.click(dialog.getByRole('button', { name: 'Save changes' }));
      expect(saved()).toEqual({
        url: '/api/grinders/grd_shop',
        body: {
          name: 'Shop grinder',
          burrType: 'conical',
          scale: { ...scale, kind: 'stepless' },
        },
      });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    it('warns that new micron figures replace a calibration, and saves them as an estimate', async () => {
      const dialog = await openEdit();
      expect(dialog.queryByText(/replaces your calibration/)).toBeNull();
      await retype(dialog.getByLabelText('µm per dial unit'), '10');
      await retype(dialog.getByLabelText('µm at setting zero'), '35');
      expect(dialog.getByText(/replaces your calibration/)).toBeInTheDocument();
      await userEvent.click(dialog.getByRole('button', { name: 'Save changes' }));
      expect(saved().body.calibration).toEqual({
        umPerUnit: 10,
        interceptUm: 35,
        source: 'estimated',
      });
    });

    it('keeps the small figures of a finely marked dial when only the other one changes', async () => {
      const dialog = await openEdit({ umPerUnit: 0.1234, interceptUm: 40, source: 'measured' });
      await retype(dialog.getByLabelText('µm at setting zero'), '35');
      await userEvent.click(dialog.getByRole('button', { name: 'Save changes' }));
      expect(saved().body.calibration).toMatchObject({ umPerUnit: 0.1234, interceptUm: 35 });
    });

    it('shows float dust left by calibrating as zero, so it can be edited', async () => {
      const dialog = await openEdit({ umPerUnit: 10, interceptUm: 1.11e-16, source: 'measured' });
      const atZero = dialog.getByLabelText('µm at setting zero');
      expect(atZero).toHaveValue('0');
      await userEvent.type(atZero, '{Backspace}35');
      expect(atZero).toHaveValue('35');
    });

    it('stays open with what was typed when the save fails', async () => {
      failWrites = true;
      const dialog = await openEdit();
      await retype(dialog.getByLabelText('Name'), 'Gu63');
      await userEvent.click(dialog.getByRole('button', { name: 'Save changes' }));
      expect(await dialog.findByText('The server fell over')).toBeInTheDocument();
      expect(dialog.getByLabelText('Name')).toHaveValue('Gu63');
      expect(dialog.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    });

    const home = { ...shop, id: 'grd_home', name: 'Home grinder' };

    it('opens on its own values while the last dialog is still fading out', async () => {
      grinders = [shop, home];
      render(
        <LazyMotion features={domAnimation}>
          <MemoryRouter>
            <ToastProvider>
              <Grinders />
            </ToastProvider>
          </MemoryRouter>
        </LazyMotion>,
      );
      await choose(shop, 'Edit');
      const menu = screen.getByRole('button', { name: 'More for Home grinder', hidden: true });
      // Fired back to back, so the exit can't finish in between.
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.getByRole('dialog', { name: 'Edit Shop grinder' })).toBeInTheDocument();
      fireEvent.click(menu);
      fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
      const dialog = within(screen.getByRole('dialog', { name: 'Edit Home grinder' }));
      expect(dialog.getByLabelText('Name')).toHaveValue('Home grinder');
    });

    it.each([
      ['Edit', 'Save changes'],
      ['Calibrate', 'Save calibration'],
    ])('a late %s save leaves another grinder’s dialog open', async (action, saveLabel) => {
      grinders = [shop, home];
      let finish = () => {};
      fetchMock.mockImplementation((url, init) =>
        init?.method === 'PATCH'
          ? new Promise((resolve) => {
              finish = () => resolve(new Response(null, { status: 204 }));
            })
          : answer(url, init),
      );
      const open = async (g: Grinder) => {
        if (action === 'Edit') await choose(g, 'Edit');
        else
          await userEvent.click(await screen.findByRole('button', { name: `Calibrate ${g.name}` }));
      };
      renderPage();
      await open(shop);
      await userEvent.click(screen.getByRole('button', { name: saveLabel }));
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await open(home);
      const reads = () =>
        fetchMock.mock.calls.filter(([, init]) => init?.method !== 'PATCH').length;
      const before = reads();
      finish();
      await waitFor(() => expect(reads()).toBeGreaterThan(before));
      // Long enough for a wrongly closed dialog to be gone.
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(screen.getByRole('dialog', { name: `${action} Home grinder` })).toBeInTheDocument();
    });

    it('is not offered for a grinder from the catalogue', async () => {
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: `More for ${k6.name}` }));
      expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Edit' })).toBeNull();
    });
  });
});
