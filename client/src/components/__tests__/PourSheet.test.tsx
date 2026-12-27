import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Shot } from '@brewlab/shared';
import PourSheet from '../PourSheet';

// The canvas work needs a real browser; here a photo comes out as it went in.
const prepared = vi.hoisted(() => [] as unknown[]);
// The size of the next photo picked.
const crop = vi.hoisted(() => ({ width: 1600, height: 1200 }));
// A test can hold a photo here while it's being prepared.
const preparing = vi.hoisted(() => ({ until: Promise.resolve() }));
vi.mock('../../lib/photo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/photo')>()),
  preparePhoto: async (file: Blob, crop?: unknown) => {
    prepared.push(crop ?? null);
    return new Blob([file], { type: 'image/webp' });
  },
  prepareCropPreview: async (file: Blob) => {
    await preparing.until;
    return {
      preview: new Blob([file], { type: 'image/webp' }),
      width: crop.width,
      height: crop.height,
    };
  },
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
  preparing.until = Promise.resolve();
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

  it('pours the chosen chip from where it was pressed, or from its centre for a key', async () => {
    open();
    const latte = screen.getByRole('button', { name: 'Latte' });
    // Mid-tap, whileTap has the 100×40 chip drawn at 80% of its size.
    latte.getBoundingClientRect = () => DOMRect.fromRect({ x: 10, y: 20, width: 80, height: 32 });
    Object.defineProperties(latte, {
      offsetWidth: { value: 100 },
      offsetHeight: { value: 40 },
    });
    fireEvent.click(latte, { detail: 1, clientX: 10 + 60, clientY: 20 + 8 });
    expect(latte).toHaveAttribute('aria-pressed', 'true');
    expect(parseFloat(latte.style.getPropertyValue('--pour-x'))).toBeCloseTo(75);
    expect(parseFloat(latte.style.getPropertyValue('--pour-y'))).toBeCloseTo(10);

    const cortado = screen.getByRole('button', { name: 'Cortado' });
    Object.defineProperties(cortado, {
      offsetWidth: { value: 120 },
      offsetHeight: { value: 40 },
    });
    cortado.focus();
    await userEvent.keyboard('{Enter}');
    expect(cortado).toHaveAttribute('aria-pressed', 'true');
    expect(cortado.style.getPropertyValue('--pour-x')).toBe('60px');
    expect(cortado.style.getPropertyValue('--pour-y')).toBe('20px');
    // The chip left behind drains back to its centre.
    expect(latte.style.getPropertyValue('--pour-x')).toBe('');
  });

  it('turns the plus while the photo box is hovered, starting fresh when the box comes back', async () => {
    serve();
    open();
    const box = () => screen.getByRole('button', { name: 'Add a photo of the cup' });
    const plus = () => box().querySelector('.pour-photo-plus');
    await userEvent.hover(box());
    expect(plus()).toHaveAttribute('data-animating', 'true');
    await userEvent.unhover(box());
    expect(plus()).not.toHaveAttribute('data-animating');

    // Picked while hovered: the box gives way to the crop window and never sees the pointer go.
    await userEvent.hover(box());
    await pickPhoto();
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(plus()).not.toHaveAttribute('data-animating');
    await userEvent.hover(box());
    expect(plus()).toHaveAttribute('data-animating', 'true');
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

  it('drops the drag hint once the photo is zoomed with the slider', async () => {
    serve();
    open();
    await pickPhoto();
    const frame = screen.getByRole('group', { name: /^Position the photo/ });
    expect(frame).not.toHaveAttribute('data-moved');
    fireEvent.change(screen.getByRole('slider', { name: 'Zoom' }), { target: { value: '1.5' } });
    expect(frame).toHaveAttribute('data-moved', 'true');
  });

  it('leaves Cmd and Ctrl shortcuts to the browser', async () => {
    serve();
    const { onDone } = open();
    await pickPhoto();
    const frame = screen.getByRole('group', { name: /^Position the photo/ });
    // fireEvent answers false when the handler called preventDefault.
    expect(fireEvent.keyDown(frame, { key: '-', metaKey: true })).toBe(true);
    expect(fireEvent.keyDown(frame, { key: '=', ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(frame, { key: 'ArrowLeft', metaKey: true })).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Save pour' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(prepared.at(-1)).toEqual({ x: 0.5, y: 0.5, zoom: 1 });
  });

  it('drags with one finger after a pointer was lost with no up or cancel', async () => {
    serve();
    const { onDone } = open();
    await pickPhoto();
    const frame = screen.getByRole('group', { name: /^Position the photo/ });
    frame.setPointerCapture = () => {};
    frame.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 200, height: 200 });
    fireEvent.pointerDown(frame, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.lostPointerCapture(frame, { pointerId: 1 });
    fireEvent.pointerDown(frame, { pointerId: 2, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(frame, { pointerId: 2, clientX: 80, clientY: 100 });
    fireEvent.pointerUp(frame, { pointerId: 2 });
    await userEvent.click(screen.getByRole('button', { name: 'Save pour' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());

    // 20px left on a 200px window showing the photo 4/3 as wide: a drag, not a pinch.
    const saved = prepared.at(-1) as { x: number; y: number; zoom: number };
    expect(saved.zoom).toBe(1);
    expect(saved.x).toBeCloseTo(0.5 + 20 / (200 * (1600 / 1200)));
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

  it('holds Remove while a replacement is prepared, which would undo it', async () => {
    open({ ...SHOT, photoUrl: '/api/photos/old' });
    let ready = () => {};
    preparing.until = new Promise((resolve) => (ready = resolve));
    await pickPhoto();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeDisabled();
    ready();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove' })).toBeEnabled());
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
