import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Coffee } from '@brewlab/shared';
import CoffeeForm from '../CoffeeForm';
import { AiProvider } from '../../lib/ai';
import { addDays } from '../../lib/format';

// The canvas work needs a real browser; here a photo comes out as it went in.
vi.mock('../../lib/photo', () => ({
  preparePhoto: async (file: Blob) => new Blob([file], { type: 'image/webp' }),
}));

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
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:preview', revokeObjectURL: () => {} }),
  );
});
afterEach(() => vi.unstubAllGlobals());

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

  it('takes an existing photo down when it is removed', async () => {
    const { fetch } = serve();
    const onSaved = vi.fn();
    render(<CoffeeForm existing={saved({ photoUrl: '/api/photos/old' })} onSaved={onSaved} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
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
    const paste = screen.getByPlaceholderText(/paste the bag copy/);
    await waitFor(() => expect(paste).toBeEnabled());
    await userEvent.type(paste, 'https://onyxcoffeelab.com/products/peru');
    return screen.getByRole('button', { name: 'Read the bag' });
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
