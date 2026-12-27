import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Coffee } from '@brewlab/shared';
import CoffeeFormPage from '../CoffeeForm';
import { AiProvider } from '../../lib/ai';
import { addDays } from '../../lib/format';

// The canvas work needs a real browser; here a photo comes out as it went in.
const crops = vi.hoisted(() => [] as unknown[]);
// A test can hold a photo here while it's being prepared.
const preparing = vi.hoisted(() => ({ until: Promise.resolve() }));
vi.mock('../../lib/photo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/photo')>()),
  preparePhoto: async (file: Blob, crop?: unknown) => {
    crops.push(crop);
    return new Blob([file], { type: 'image/webp' });
  },
  prepareScan: async (file: Blob) => new Blob([file], { type: 'image/webp' }),
  prepareCropPreview: async (file: Blob) => {
    await preparing.until;
    return { preview: new Blob([file], { type: 'image/webp' }), width: 1600, height: 1200 };
  },
}));

function CoffeeForm(props: { existing?: Coffee; onSaved: (c: Coffee) => void }) {
  return (
    <MemoryRouter>
      <CoffeeFormPage back={{ to: '/coffees', label: 'coffees' }} {...props} />
    </MemoryRouter>
  );
}

const saved = (over: Partial<Coffee> = {}): Coffee => ({
  id: 'cof_new',
  ownerId: 'usr_1',
  ownerName: 'Sam',
  name: 'Peru',
  roaster: 'Onyx',
  origin: null,
  region: null,
  producer: null,
  varietal: null,
  process: null,
  roastLevel: null,
  altitudeMasl: null,
  roastDate: null,
  tastingNotes: [],
  url: null,
  notes: null,
  isPublic: false,
  clonedFromId: null,
  createdAt: '2026-11-24T00:00:00Z',
  pinnedAt: null,
  finishedAt: null,
  bagOpenedAt: null,
  freezer: [],
  spareBags: [],
  photoUrl: null,
  ...over,
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Answers coffee writes; photo uploads fail while `photoFails` is set.
function serve({ photoFails = false } = {}) {
  const state = { photoFails };
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/photo')) {
      if (init?.method === 'DELETE') return json(200, saved({ photoUrl: null }));
      if (state.photoFails) return json(500, { error: 'Upload fell over' });
      return json(200, saved({ photoUrl: '/api/photos/p1' }));
    }
    return json(init?.method === 'POST' ? 201 : 200, saved());
  });
  vi.stubGlobal('fetch', fetch);
  return { fetch, state };
}

const calls = (fetch: ReturnType<typeof vi.fn>) =>
  fetch.mock.calls.map(([url, init]) => `${(init as RequestInit)?.method ?? 'GET'} ${url}`);

beforeEach(() => {
  crops.length = 0;
  // jsdom has no layout to scroll.
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:preview', revokeObjectURL: () => {} }),
  );
});
afterEach(() => {
  preparing.until = Promise.resolve();
  vi.unstubAllGlobals();
});

async function fillAndPick() {
  await userEvent.type(screen.getByPlaceholderText('Guji Uraga'), 'Peru');
  await userEvent.type(screen.getByPlaceholderText('Onyx Coffee Lab'), 'Onyx');
  await userEvent.upload(
    screen.getByTestId('photo-input'),
    new File(['jpeg bytes'], 'bag.jpg', { type: 'image/jpeg' }),
  );
  await screen.findByRole('button', { name: 'Replace photo' });
}

describe('CoffeeForm: the bag photo', () => {
  it('saves the coffee, then uploads the photo, and hands back the coffee with it', async () => {
    const { fetch } = serve();
    const onSaved = vi.fn();
    render(<CoffeeForm onSaved={onSaved} />);
    await fillAndPick();
    await userEvent.click(screen.getByRole('button', { name: 'Add coffee' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls(fetch)).toEqual(['POST /api/coffees', 'PUT /api/coffees/cof_new/photo']);
    const upload = fetch.mock.calls[1][1] as RequestInit;
    expect((upload.body as Blob).type).toBe('image/webp');
    expect(onSaved.mock.calls[0][0].photoUrl).toBe('/api/photos/p1');
  });

  it('saves the square the photo was moved and zoomed to', async () => {
    serve();
    const onSaved = vi.fn();
    render(<CoffeeForm onSaved={onSaved} />);
    await fillAndPick();
    fireEvent.change(screen.getByRole('slider', { name: 'Zoom' }), { target: { value: '2' } });
    screen.getByRole('group', { name: /^Position the photo/ }).focus();
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.click(screen.getByRole('button', { name: 'Add coffee' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(crops).toEqual([{ x: expect.closeTo(0.51875), y: 0.5, zoom: 2 }]);
  });

  it('moves keyboard focus from Add photo to the photo it adds', async () => {
    render(<CoffeeForm onSaved={vi.fn()} />);
    await fillAndPick();
    expect(screen.getByRole('group', { name: /^Position the photo/ })).toHaveFocus();
  });

  it('when the photo fails, says the coffee is saved, and a retry updates rather than adds it again', async () => {
    const { fetch, state } = serve({ photoFails: true });
    const onSaved = vi.fn();
    render(<CoffeeForm onSaved={onSaved} />);
    await fillAndPick();
    await userEvent.click(screen.getByRole('button', { name: 'Add coffee' }));

    expect(
      await screen.findByText("The coffee is saved, but the photo didn't save: Upload fell over"),
    ).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();

    // Leaving now loses the photo, not the coffee.
    const confirm = vi.fn((_message: string) => false);
    vi.stubGlobal('confirm', confirm);
    await userEvent.click(screen.getAllByRole('link', { name: /coffees/ })[0]);
    expect(confirm.mock.calls[0][0]).toMatch(/^Leave without saving\?/);

    state.photoFails = false;
    await userEvent.click(screen.getByRole('button', { name: 'Add coffee' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls(fetch)).toEqual([
      'POST /api/coffees',
      'PUT /api/coffees/cof_new/photo',
      'PATCH /api/coffees/cof_new',
      'PUT /api/coffees/cof_new/photo',
    ]);
  });

  it('holds Remove while a replacement is prepared, which would undo it', async () => {
    render(<CoffeeForm existing={saved({ photoUrl: '/api/photos/old' })} onSaved={vi.fn()} />);
    let ready = () => {};
    preparing.until = new Promise((resolve) => (ready = resolve));
    await userEvent.upload(
      screen.getByTestId('photo-input'),
      new File(['jpeg bytes'], 'bag.jpg', { type: 'image/jpeg' }),
    );
    expect(screen.getByRole('button', { name: 'Remove photo' })).toBeDisabled();
    ready();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove photo' })).toBeEnabled());
  });

  it('sends only what was edited, and a field put back after a failed photo', async () => {
    const { fetch, state } = serve({ photoFails: true });
    const onSaved = vi.fn();
    render(<CoffeeForm existing={saved({ notes: 'Old notes' })} onSaved={onSaved} />);
    const sent = () =>
      fetch.mock.calls
        .filter(([, init]) => init?.method === 'PATCH')
        .map(([, init]) => JSON.parse(String(init?.body)));
    const roaster = screen.getByPlaceholderText('Onyx Coffee Lab');
    await userEvent.type(roaster, ' Lab');
    await userEvent.upload(
      screen.getByTestId('photo-input'),
      new File(['jpeg bytes'], 'bag.jpg', { type: 'image/jpeg' }),
    );
    await screen.findByRole('button', { name: 'Replace photo' });
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText(/^The coffee is saved, but the photo didn't save/);
    expect(sent()).toEqual([{ roaster: 'Onyx Lab' }]);

    state.photoFails = false;
    await userEvent.clear(roaster);
    await userEvent.type(roaster, 'Onyx');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent()[1]).toEqual({ roaster: 'Onyx' });
  });

  it('takes an existing photo down when it is removed', async () => {
    const { fetch } = serve();
    const onSaved = vi.fn();
    render(<CoffeeForm existing={saved({ photoUrl: '/api/photos/old' })} onSaved={onSaved} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove photo' }));
    expect(screen.getByRole('button', { name: 'Add photo' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls(fetch)).toEqual([
      'PATCH /api/coffees/cof_new',
      'DELETE /api/coffees/cof_new/photo',
    ]);
  });

  it('leaves the photo alone when it is not touched', async () => {
    const { fetch } = serve();
    const onSaved = vi.fn();
    render(<CoffeeForm existing={saved({ photoUrl: '/api/photos/old' })} onSaved={onSaved} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls(fetch)).toEqual(['PATCH /api/coffees/cof_new']);
  });
});

describe('CoffeeForm: reading the bag', () => {
  const extraction = {
    name: 'Peru',
    roaster: 'Onyx',
    origin: 'Peru',
    region: null,
    producer: null,
    varietal: null,
    process: null,
    roastLevel: null,
    altitudeMasl: null,
    roastDate: null,
    tastingNotes: [],
    notFound: ['region'],
    derived: ['origin'],
  };

  // Answers each extract with the next of `reads`; a save fails with `saveError`.
  function serveReads(reads: Response[], saveError?: string) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/ai/status')) return json(200, { enabled: true });
        if (url.endsWith('/coffees')) return json(400, { error: saveError });
        return reads.shift() ?? json(500, { error: 'No more reads' });
      }),
    );
  }

  async function renderAndPaste() {
    render(
      <AiProvider>
        <CoffeeForm onSaved={vi.fn()} />
      </AiProvider>,
    );
    const paste = screen.getByLabelText('Link or bag copy');
    await waitFor(() => expect(paste).toBeEnabled());
    await userEvent.type(paste, 'https://onyxcoffeelab.com/products/peru');
    return screen.getByRole('button', { name: 'Fill in details' });
  }

  it('alerts a failed read and keeps the warning about fields the model filled', async () => {
    serveReads([
      json(200, extraction),
      json(424, { error: 'Could not read that page: That page returned 429.' }),
    ]);
    const button = await renderAndPaste();

    await userEvent.click(button);
    expect(await screen.findByText('Check origin')).toBeInTheDocument();

    await userEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('That page returned 429');
    expect(screen.getByPlaceholderText('Ethiopia')).toHaveValue('Peru');
    expect(screen.getByText('Check origin')).toBeInTheDocument();
  });

  it('names what a link left out, without offering another side of the bag', async () => {
    serveReads([json(200, extraction)]);
    await userEvent.click(await renderAndPaste());
    expect(await screen.findByText('Still missing: region.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Scan another side/ })).not.toBeInTheDocument();
  });

  it('clears an earlier save error once a read starts', async () => {
    serveReads([json(200, extraction)], 'The server is down for maintenance');
    const button = await renderAndPaste();
    await userEvent.type(screen.getByPlaceholderText('Guji Uraga'), 'Peru');
    await userEvent.type(screen.getByPlaceholderText('Onyx Coffee Lab'), 'Onyx');

    await userEvent.click(screen.getByRole('button', { name: 'Add coffee' }));
    expect(await screen.findByText('The server is down for maintenance')).toBeInTheDocument();

    await userEvent.click(button);
    await screen.findByText('Check origin');
    expect(screen.queryByText('The server is down for maintenance')).not.toBeInTheDocument();
  });
});

describe('CoffeeForm: folding the AI section', () => {
  const phone = (matches: boolean) =>
    vi.stubGlobal('matchMedia', () => ({
      matches,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  const section = () => screen.getByText('Fill in from the bag').closest('details');

  it('starts folded on a phone and open elsewhere', () => {
    serve();
    phone(true);
    const { unmount } = render(<CoffeeForm onSaved={vi.fn()} />);
    expect(section()).not.toHaveAttribute('open');
    unmount();

    phone(false);
    render(<CoffeeForm onSaved={vi.fn()} />);
    expect(section()).toHaveAttribute('open');
  });

  it('opens again to show a failure when it was folded mid-read', async () => {
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url.endsWith('/ai/status')
          ? Promise.resolve(json(200, { enabled: true }))
          : new Promise<Response>((resolve) => (answer = resolve)),
      ),
    );
    render(
      <AiProvider>
        <CoffeeForm onSaved={vi.fn()} />
      </AiProvider>,
    );
    const paste = screen.getByLabelText('Link or bag copy');
    await waitFor(() => expect(paste).toBeEnabled());
    await userEvent.type(paste, 'https://onyxcoffeelab.com/products/peru');
    await userEvent.click(screen.getByRole('button', { name: 'Fill in details' }));
    await userEvent.click(screen.getByText('Fill in from the bag'));
    expect(section()).not.toHaveAttribute('open');

    answer(json(424, { error: 'That page returned 429.' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That page returned 429');
    expect(section()).toHaveAttribute('open');
  });

  it('is not offered when editing', () => {
    render(<CoffeeForm existing={saved()} onSaved={vi.fn()} />);
    expect(screen.queryByText('Fill in from the bag')).not.toBeInTheDocument();
  });
});

describe('CoffeeForm: scanning the bag', () => {
  const front = {
    name: 'Peru',
    roaster: 'Onyx',
    origin: 'Peru',
    region: null,
    producer: null,
    varietal: null,
    process: null,
    roastLevel: null,
    altitudeMasl: null,
    roastDate: '2026-12-01',
    tastingNotes: ['cocoa'],
    notFound: ['region', 'altitudeMasl'],
    derived: ['origin'],
  };
  const back = {
    ...front,
    name: '',
    roaster: 'Onyx Coffee Lab',
    origin: null,
    region: 'Cajamarca',
    altitudeMasl: 1800,
    roastDate: null,
    tastingNotes: [],
    notFound: ['name', 'origin', 'roastDate'],
    derived: [],
  };

  async function renderWith(reads: Response[]) {
    const fetch = vi.fn(async (url: string, _init?: RequestInit) =>
      url.endsWith('/ai/status')
        ? json(200, { enabled: true })
        : (reads.shift() ?? json(500, { error: 'No more reads' })),
    );
    vi.stubGlobal('fetch', fetch);
    render(
      <AiProvider>
        <CoffeeForm onSaved={vi.fn()} />
      </AiProvider>,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Scan bag' })).toBeEnabled());
    return fetch;
  }

  const scan = () =>
    userEvent.upload(
      screen.getByTestId('scan-input'),
      new File(['jpeg bytes'], 'bag.jpg', { type: 'image/jpeg' }),
    );

  it('sends the photo, fills the form with the roast date, and keeps it as the bag photo', async () => {
    const fetch = await renderWith([json(200, front)]);
    await scan();

    expect(await screen.findByRole('button', { name: 'Replace photo' })).toBeInTheDocument();
    const [url, init] = fetch.mock.calls[1];
    expect(url).toBe('/api/ai/extract-coffee-photo');
    expect(init?.body).toBeInstanceOf(Blob);
    expect(screen.getByPlaceholderText('Guji Uraga')).toHaveValue('Peru');
    expect(screen.getByLabelText(/^Roast date/)).toHaveValue('2026-12-01');
    expect(screen.getByText('Check origin')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Coffee details imported.');
    expect(screen.getByText('Still missing: region, altitude.')).toBeInTheDocument();
  });

  it('a second photo fills the gaps, overwrites nothing, and keeps the earlier warning', async () => {
    await renderWith([json(200, front), json(200, back)]);
    await scan();
    // The quiet action opens the same picker as Scan bag.
    const opened = vi.spyOn(screen.getByTestId('scan-input'), 'click');
    await userEvent.click(await screen.findByRole('button', { name: /^Scan another side/ }));
    expect(opened).toHaveBeenCalledOnce();
    await scan();

    await waitFor(() => expect(screen.getByPlaceholderText('Guji')).toHaveValue('Cajamarca'));
    expect(screen.getByLabelText('Altitude (masl)')).toHaveValue(1800);
    expect(screen.getByPlaceholderText('Guji Uraga')).toHaveValue('Peru');
    expect(screen.getByPlaceholderText('Onyx Coffee Lab')).toHaveValue('Onyx');
    expect(screen.getByLabelText(/^Roast date/)).toHaveValue('2026-12-01');
    expect(screen.getByText('Check origin')).toBeInTheDocument();
    expect(screen.queryByText(/Still missing/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Scan another side/ })).not.toBeInTheDocument();
  });

  it('drops the warning once another side states what was guessed', async () => {
    await renderWith([json(200, front), json(200, { ...back, origin: 'Peru' })]);
    await scan();
    await screen.findByText('Check origin');
    await scan();
    await waitFor(() => expect(screen.getByPlaceholderText('Guji')).toHaveValue('Cajamarca'));
    expect(screen.queryByText('Check origin')).not.toBeInTheDocument();
  });

  it('keeps the warning after a link that does not state what was guessed', async () => {
    await renderWith([json(200, front), json(200, back)]);
    await scan();
    await screen.findByText('Check origin');
    await userEvent.type(screen.getByLabelText('Link or bag copy'), 'https://onyx.com/peru');
    await userEvent.click(screen.getByRole('button', { name: 'Fill in details' }));
    await waitFor(() => expect(screen.getByPlaceholderText('Guji')).toHaveValue('Cajamarca'));
    expect(screen.getByText('Check origin')).toBeInTheDocument();
  });

  it('counts as imported when only the photo could not be kept', async () => {
    await renderWith([json(200, front)]);
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: () => {
          throw new Error('Out of memory');
        },
      }),
    );
    await scan();
    expect(await screen.findByText('Out of memory')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Coffee details imported.');
  });

  it('drops the warning once the guess is corrected', async () => {
    await renderWith([json(200, front)]);
    await scan();
    await screen.findByText('Check origin');
    await userEvent.type(screen.getByPlaceholderText('Ethiopia'), ' (north)');
    expect(screen.queryByText('Check origin')).not.toBeInTheDocument();
  });

  it('leaves a chosen bag photo and typed fields alone', async () => {
    await renderWith([json(200, front)]);
    let n = 0;
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => `blob:${++n}` }));
    await fillAndPick();
    await userEvent.clear(screen.getByPlaceholderText('Guji Uraga'));
    await userEvent.type(screen.getByPlaceholderText('Guji Uraga'), 'My name for it');
    await scan();
    await screen.findByText('Check origin');
    expect(screen.getByPlaceholderText('Guji Uraga')).toHaveValue('My name for it');
    expect(n).toBe(1);
  });

  it('alerts a photo with no coffee in it, and does not keep the photo', async () => {
    await renderWith([json(424, { error: "Couldn't find coffee details in that photo." })]);
    await scan();
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't find coffee details");
    expect(screen.getByRole('button', { name: 'Add photo' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Scan bag' })).toBeEnabled();
  });
});

describe('CoffeeForm: on a phone', () => {
  const found = {
    name: 'Peru',
    roaster: 'Onyx',
    origin: 'Peru',
    region: null,
    producer: null,
    varietal: null,
    process: null,
    roastLevel: null,
    altitudeMasl: null,
    roastDate: null,
    tastingNotes: [],
    notFound: ['region', 'producer'],
    derived: ['origin'],
  };

  async function renderWith(reads: Response[]) {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/ai/status') ? json(200, { enabled: true }) : reads.shift()!,
      ),
    );
    render(
      <AiProvider>
        <CoffeeForm onSaved={vi.fn()} />
      </AiProvider>,
    );
    await userEvent.click(screen.getByText('Fill in from the bag'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Scan bag' })).toBeEnabled());
  }

  const scan = () =>
    userEvent.upload(
      screen.getByTestId('scan-input'),
      new File(['jpeg bytes'], 'bag.jpg', { type: 'image/jpeg' }),
    );
  const section = () => screen.getByTestId('scan-input').closest('details');

  it('folds to its result after the first scan, and is then left as it is', async () => {
    await renderWith([json(200, found), json(200, { ...found, region: 'Cajamarca' })]);
    await scan();

    expect(await screen.findByText('Review before saving, especially origin.')).toBeVisible();
    expect(section()).not.toHaveAttribute('open');
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('Coffee details imported.'),
    );
    expect(section()).not.toContainElement(screen.getByRole('status'));
    expect(screen.getByRole('button', { name: 'Scan another side' })).toBeEnabled();

    // Opened again, it has the full list, and another scan leaves it open.
    await userEvent.click(screen.getByText('Review before saving, especially origin.'));
    expect(section()).toHaveAttribute('open');
    expect(screen.getByText('Still missing: region, producer.')).toBeInTheDocument();
    await scan();
    expect(await screen.findByText('Still missing: producer.')).toBeInTheDocument();
    expect(section()).toHaveAttribute('open');
  });

  it('hands focus to the heading after a read started from the keyboard, but not after a tap', async () => {
    const read = async (press: (button: HTMLElement) => Promise<void>) => {
      await renderWith([json(200, found)]);
      await userEvent.type(screen.getByLabelText('Link or bag copy'), 'Onyx Peru washed');
      await press(screen.getByRole('button', { name: 'Fill in details' }));
      await screen.findByText('Review before saving, especially origin.');
      return section()!.querySelector('summary');
    };

    expect(await read((button) => userEvent.click(button))).not.toHaveFocus();
    cleanup();
    expect(
      await read(async (button) => {
        button.focus();
        await userEvent.keyboard('{Enter}');
      }),
    ).toHaveFocus();
  });

  it('opens to show why another scan failed', async () => {
    await renderWith([json(200, found), json(424, { error: 'No coffee in that photo.' })]);
    await scan();
    await screen.findByRole('button', { name: 'Scan another side' });
    await scan();
    expect(await screen.findByRole('alert')).toHaveTextContent('No coffee in that photo.');
    expect(section()).toHaveAttribute('open');
  });

  it('shows the photo as a cover, and adjusts, replaces or removes it in a dialog', async () => {
    await renderWith([]);
    await userEvent.upload(
      screen.getByTestId('photo-input'),
      new File(['jpeg bytes'], 'bag.jpg', { type: 'image/jpeg' }),
    );
    const edit = await screen.findByRole('button', { name: 'Edit photo' });
    expect(edit).toHaveFocus();
    expect(screen.queryByRole('slider', { name: 'Zoom' })).not.toBeInTheDocument();

    // New to the page it waits to fade in; opened again in the dialog it's simply there.
    expect(edit.querySelector('img')).toHaveAttribute('data-pending');
    fireEvent.load(edit.querySelector('img')!);
    expect(edit.querySelector('img')).not.toHaveAttribute('data-pending');

    await userEvent.click(edit);
    const dialog = screen.getByRole('dialog', { name: 'Edit photo' });
    expect(dialog.querySelector('img')).not.toHaveAttribute('data-pending');
    fireEvent.change(within(dialog).getByRole('slider', { name: 'Zoom' }), {
      target: { value: '2' },
    });
    expect(dialog).toHaveTextContent('Location data is removed before uploading.');
    expect(within(dialog).getByRole('button', { name: 'Replace photo' })).toBeEnabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(edit.querySelector('img')).toHaveStyle({ height: '200%' });

    await userEvent.click(edit);
    await userEvent.click(screen.getByRole('button', { name: 'Remove photo' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Add photo' })).toHaveFocus();
  });
});

describe('CoffeeForm: the roast date', () => {
  const today = new Date().toLocaleDateString('en-CA');

  it('refuses a date after today, and saves today', async () => {
    const { fetch } = serve();
    const onSaved = vi.fn();
    render(<CoffeeForm existing={saved()} onSaved={onSaved} />);
    const date = screen.getByLabelText(/^Roast date/);

    fireEvent.change(date, { target: { value: addDays(today, 1) } });
    expect(date).toBeInvalid();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(fetch).not.toHaveBeenCalled();

    fireEvent.change(date, { target: { value: today } });
    expect(date).toBeValid();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });
});
