import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Shot } from '@brewlab/shared';
import PourSheet from '../PourSheet';

// The canvas work needs a real browser; here a photo comes out as it went in.
const prepared = vi.hoisted(() => [] as unknown[]);
// The size of the next photo picked.
const crop = vi.hoisted(() => ({ width: 1600, height: 1200 }));
vi.mock('../../lib/photo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/photo')>()),
  preparePhoto: async (file: Blob, crop?: unknown) => {
    prepared.push(crop ?? null);
    return new Blob([file], { type: 'image/webp' });
  },
  prepareCropPreview: async (file: Blob) => ({
    preview: new Blob([file], { type: 'image/webp' }),
    width: crop.width,
    height: crop.height,
  }),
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
  crop.width = 1600;
  crop.height = 1200;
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

  it('uploads the square chosen by dragging, the keys and the zoom', async () => {
    const { fetch } = serve();
    const { onDone } = open();
    await pickPhoto();
    const frame = screen.getByRole('group', { name: /^Position the photo/ });

    fireEvent.change(screen.getByRole('slider', { name: 'Zoom' }), { target: { value: '2' } });
    frame.focus();
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    await userEvent.click(screen.getByRole('button', { name: 'Save pour' }));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls(fetch)).toEqual(['PUT /api/shots/sht_1/photo']);
    // Two steps left of 5% of the visible 600px square, on a 1600px-wide photo.
    expect(prepared.at(-1)).toEqual({ x: 0.5 - (2 * 0.05 * 600) / 1600, y: 0.5, zoom: 2 });
  });

  it('keeps a small photo from zooming in so far that it comes out blurry', async () => {
    crop.width = 640;
    crop.height = 480;
    serve();
    open();
    await pickPhoto();
    expect(screen.getByRole('slider', { name: 'Zoom' })).toBeDisabled();
    screen.getByRole('group', { name: /^Position the photo/ }).focus();
    await userEvent.keyboard('{+}{+}');
    await userEvent.click(screen.getByRole('button', { name: 'Save pour' }));
    await waitFor(() => expect(prepared.at(-1)).toEqual({ x: 0.5, y: 0.5, zoom: 1 }));
  });

  it('zooms a trackpad pinch around the pointer, not the page', async () => {
    serve();
    const { onDone } = open();
    await pickPhoto();
    const frame = screen.getByRole('group', { name: /^Position the photo/ });
    frame.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 200, height: 200 });
    const pinch = new WheelEvent('wheel', {
      ctrlKey: true,
      deltaY: -50,
      clientX: 150,
      clientY: 100,
      cancelable: true,
    });
    frame.dispatchEvent(pinch);
    expect(pinch.defaultPrevented).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Save pour' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());

    // The point 50px right of centre stays under the pointer as the photo grows.
    const zoom = Math.exp(0.5);
    const across = (z: number) => 200 * (1600 / 1200) * z;
    const saved = prepared.at(-1) as { x: number; y: number; zoom: number };
    expect(saved.zoom).toBeCloseTo(zoom);
    expect(saved.x).toBeCloseTo(0.5 + 50 / across(1) - 50 / across(zoom));
    expect(saved.y).toBeCloseTo(0.5);
  });

  it('holds the photo still while the save is under way', async () => {
    const { fetch } = serve();
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    const answer = fetch.getMockImplementation();
    fetch.mockImplementation(async (url: string, init?: RequestInit) => {
      await held;
      return answer?.(url, init) ?? json(500, null);
    });
    open();
    await pickPhoto();
    await userEvent.click(screen.getByRole('button', { name: 'Save pour' }));
    const frame = screen.getByRole('group', { name: /^Position the photo/ });
    expect(frame).toHaveAttribute('aria-disabled', 'true');
    const before = frame.querySelector('img')?.getAttribute('style');
    fireEvent.keyDown(frame, { key: 'ArrowLeft' });
    expect(frame.querySelector('img')?.getAttribute('style')).toBe(before);
    release();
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
