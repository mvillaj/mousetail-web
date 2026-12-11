import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Shot } from '@brewlab/shared';
import PourSheet from '../PourSheet';

// The canvas work needs a real browser; here a photo comes out as it went in.
vi.mock('../../lib/photo', () => ({
  preparePhoto: async (file: Blob) => new Blob([file], { type: 'image/webp' }),
}));

const SHOT = {
  id: 'sht_1',
  milkDrink: null,
  latteArt: null,
  photoUrl: null,
} as Shot;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Answers pour writes; photo uploads fail while `photoFails` is set.
function serve({ photoFails = false } = {}) {
  const state = { photoFails };
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/photo')) {
      if (init?.method === 'DELETE') return json(200, { ...SHOT, photoUrl: null });
      if (state.photoFails) return json(500, { error: 'Upload fell over' });
      return json(200, { ...SHOT, photoUrl: '/api/photos/p1' });
    }
    return json(200, { ...SHOT, ...JSON.parse(String(init?.body)) });
  });
  vi.stubGlobal('fetch', fetch);
  return { fetch, state };
}

const calls = (fetch: ReturnType<typeof vi.fn>) =>
  fetch.mock.calls.map(([url, init]) => `${(init as RequestInit)?.method ?? 'GET'} ${url}`);

function open(shot: Shot = SHOT) {
  const onSaved = vi.fn();
  const onDone = vi.fn();
  const onSavingChange = vi.fn();
  render(
    <PourSheet shot={shot} onSaved={onSaved} onSavingChange={onSavingChange} onDone={onDone} />,
  );
  return { onSaved, onDone, onSavingChange };
}

const pickPhoto = () =>
  userEvent.upload(
    screen.getByTestId('pour-photo-input'),
    new File(['jpeg bytes'], 'cup.jpg', { type: 'image/jpeg' }),
  );

beforeEach(() => {
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:preview', revokeObjectURL: () => {} }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('PourSheet', () => {
  it('asks for a pattern only once a drink is picked, and drops it with the drink', async () => {
    open();
    expect(screen.queryByRole('group', { name: 'Pattern' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Latte' }));
    const pattern = screen.getByRole('group', { name: 'Pattern' });
    await userEvent.click(within(pattern).getByRole('button', { name: 'Rosetta' }));
    await userEvent.click(screen.getByRole('button', { name: 'Latte' }));
    expect(screen.queryByRole('group', { name: 'Pattern' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Latte' }));
    expect(
      within(screen.getByRole('group', { name: 'Pattern' })).getByRole('button', {
        name: 'Rosetta',
      }),
    ).toHaveAttribute('aria-pressed', 'false');
  });

  it('saves the pour, then uploads the photo, and closes', async () => {
    const { fetch } = serve();
    const { onSaved, onDone } = open();
    await userEvent.click(screen.getByRole('button', { name: 'Flat white' }));
    await userEvent.click(screen.getByRole('button', { name: 'Tulip' }));
    await pickPhoto();
    await userEvent.click(screen.getByRole('button', { name: 'Save pour' }));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls(fetch)).toEqual(['PUT /api/shots/sht_1/pour', 'PUT /api/shots/sht_1/photo']);
    expect(JSON.parse(String((fetch.mock.calls[0][1] as RequestInit).body))).toEqual({
      milkDrink: 'flat-white',
      latteArt: 'tulip',
    });
    expect(((fetch.mock.calls[1][1] as RequestInit).body as Blob).type).toBe('image/webp');
    expect(onSaved.mock.calls.at(-1)?.[0].photoUrl).toBe('/api/photos/p1');
  });

  it('keeps the sheet open with the reason when the photo fails, and keeps the saved pour', async () => {
    const { fetch, state } = serve({ photoFails: true });
    const { onSaved, onDone, onSavingChange } = open();
    await userEvent.click(screen.getByRole('button', { name: 'Cortado' }));
    await pickPhoto();
    await userEvent.click(screen.getByRole('button', { name: 'Save pour' }));

    expect(await screen.findByText('Upload fell over')).toBeInTheDocument();
    expect(onSavingChange.mock.calls).toEqual([[true], [false]]);
    expect(onDone).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onSaved.mock.calls[0][0].milkDrink).toBe('cortado');

    state.photoFails = false;
    await userEvent.click(screen.getByRole('button', { name: 'Save pour' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls(fetch).at(-1)).toBe('PUT /api/shots/sht_1/photo');
  });

  it('takes an existing photo down when it is removed', async () => {
    const { fetch } = serve();
    const { onDone } = open({ ...SHOT, photoUrl: '/api/photos/old' });
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.getByRole('button', { name: 'Add a photo of the cup' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save pour' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls(fetch)).toEqual(['DELETE /api/shots/sht_1/photo']);
  });
});
