import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Coffee } from '@brewlab/shared';
import Coffees from '../Coffees';

const coffee = (
  id: string,
  name: string,
  createdAt: string,
  pinnedAt: string | null = null,
  finishedAt: string | null = null,
) =>
  ({
    id,
    ownerId: 'usr_1',
    ownerName: 'Ada',
    name,
    roaster: 'Roastery',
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
    createdAt,
    pinnedAt,
    finishedAt,
    bagOpenedAt: null,
    freezer: [],
    spareBags: [],
    photoUrl: null,
  }) satisfies Coffee;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Pin requests are held until released: all at once (`answer`) or individually (`answerAt`).
function serve(shelf: Coffee[], { fail = false } = {}) {
  const pending: Array<() => void> = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const pin = /^\/api\/coffees\/([^/]+)\/pin$/.exec(url);
    if (pin) {
      await new Promise<void>((go) => pending.push(go));
      if (fail) return json(500, { error: 'The server fell over' });
      const c = shelf.find((x) => x.id === pin[1])!;
      return json(200, {
        ...c,
        pinnedAt: init?.method === 'PUT' ? '2026-11-20T10:00:00.000Z' : null,
      });
    }
    if (init?.method === 'DELETE') return new Response(null, { status: 204 });
    return json(200, shelf);
  });
  vi.stubGlobal('fetch', fetch);
  return {
    fetch,
    answer: () => pending.splice(0).forEach((go) => go()),
    answerAt: (i: number) => pending[i](),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

function renderShelf() {
  return render(
    <MemoryRouter>
      <Coffees />
    </MemoryRouter>,
  );
}

const group = (name: string) => screen.getByRole('region', { name });
const namesIn = (region: HTMLElement) =>
  within(region)
    .getAllByRole('link')
    .map((l) => l.textContent);

describe('My coffees: pinning', () => {
  it('shows pinned coffees in their own group on top', async () => {
    serve([
      coffee('cof_a', 'Kenya', '2026-01-01', '2026-04-01'),
      coffee('cof_b', 'Peru', '2026-02-01'),
      coffee('cof_c', 'Ethiopia', '2026-03-01'),
    ]);
    renderShelf();
    expect(namesIn(await screen.findByRole('region', { name: 'Pinned' }))).toEqual(['Kenya']);
    expect(namesIn(group('On the shelf'))).toEqual(['Ethiopia', 'Peru']);
    expect(screen.getByRole('button', { name: 'Pin Kenya' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('puts finished bags in their own group at the bottom, with nothing to pin', async () => {
    serve([
      coffee('cof_a', 'Kenya', '2026-01-01', '2026-04-01', '2026-11-30T10:00:00.000Z'),
      coffee('cof_b', 'Peru', '2026-02-01'),
    ]);
    renderShelf();
    expect(namesIn(await screen.findByRole('region', { name: 'Finished' }))).toEqual(['Kenya']);
    expect(namesIn(group('On the shelf'))).toEqual(['Peru']);
    expect(screen.queryByRole('region', { name: 'Pinned' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pin Kenya' })).toBeNull();
  });

  it('puts frozen bags in the freezer, after the shelf, with nothing to pin', async () => {
    const frozen = {
      ...coffee('cof_a', 'Kenya', '2026-01-01', '2026-04-01'),
      freezer: [{ id: 'frz_1', frozenOn: '2026-11-20', thawedOn: null }],
    };
    serve([
      frozen,
      coffee('cof_b', 'Peru', '2026-02-01'),
      coffee('cof_c', 'Brazil', '2026-01-15', null, '2026-11-30T10:00:00.000Z'),
    ]);
    renderShelf();
    const freezer = await screen.findByRole('region', { name: 'In the freezer' });
    expect(namesIn(freezer)).toEqual(['Kenya']);
    expect(within(freezer).getByText(/^Frozen /)).toHaveClass('tag', 'cool');
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'On the shelf',
      'In the freezer',
      'Finished',
    ]);
    expect(screen.queryByRole('region', { name: 'Pinned' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pin Kenya' })).toBeNull();
  });

  it('puts a finished coffee back on the shelf while a sealed spare waits, to pin like any', async () => {
    const sealed = { id: 'spr_1', roastDate: null, addedAt: '2026-11-01', freezer: [] };
    const frozenSpare = {
      id: 'spr_2',
      roastDate: null,
      addedAt: '2026-11-01',
      freezer: [{ id: 'frz_2', frozenOn: '2026-11-20', thawedOn: null }],
    };
    const done = '2026-11-30T10:00:00.000Z';
    serve([
      { ...coffee('cof_a', 'Kenya', '2026-01-01', null, done), spareBags: [sealed] },
      { ...coffee('cof_b', 'Peru', '2026-02-01', null, done), spareBags: [frozenSpare] },
      coffee('cof_c', 'Brazil', '2026-01-15', null, done),
    ]);
    renderShelf();
    expect(namesIn(await screen.findByRole('region', { name: 'On the shelf' }))).toEqual(['Kenya']);
    expect(namesIn(group('In the freezer'))).toEqual(['Peru']);
    expect(namesIn(group('Finished'))).toEqual(['Brazil']);
    expect(screen.getByRole('button', { name: 'Pin Kenya' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pin Peru' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pin Brazil' })).toBeNull();
  });

  it('with nothing pinned, is one shelf with no group headings', async () => {
    serve([coffee('cof_b', 'Peru', '2026-02-01')]);
    renderShelf();
    await screen.findByRole('link', { name: 'Peru' });
    expect(screen.queryByRole('heading', { name: 'Pinned' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'On the shelf' })).toBeNull();
  });

  it('moves a coffee to the top as soon as it is pinned, then saves it', async () => {
    const server = serve([coffee('cof_b', 'Peru', '2026-02-01')]);
    renderShelf();
    await userEvent.click(await screen.findByRole('button', { name: 'Pin Peru' }));

    // Moved before the server has answered.
    expect(namesIn(group('Pinned'))).toEqual(['Peru']);
    expect(server.fetch).toHaveBeenCalledWith(
      '/api/coffees/cof_b/pin',
      expect.objectContaining({ method: 'PUT' }),
    );
    server.answer();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Pin Peru' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
  });

  it('unpins back onto the shelf', async () => {
    const server = serve([
      coffee('cof_a', 'Kenya', '2026-01-01', '2026-04-01'),
      coffee('cof_b', 'Peru', '2026-02-01'),
    ]);
    renderShelf();
    await userEvent.click(await screen.findByRole('button', { name: 'Pin Kenya' }));
    expect(server.fetch).toHaveBeenCalledWith(
      '/api/coffees/cof_a/pin',
      expect.objectContaining({ method: 'DELETE' }),
    );
    expect(screen.queryByRole('region', { name: 'Pinned' })).toBeNull();
    server.answer();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Pin Kenya' })).toHaveAttribute(
        'aria-pressed',
        'false',
      ),
    );
  });

  it('puts the coffee back and says so when the save fails', async () => {
    const server = serve([coffee('cof_b', 'Peru', '2026-02-01')], { fail: true });
    renderShelf();
    await userEvent.click(await screen.findByRole('button', { name: 'Pin Peru' }));
    expect(screen.getByRole('region', { name: 'Pinned' })).toBeInTheDocument();
    server.answer();
    await waitFor(() =>
      expect(document.querySelector('.banner')).toHaveTextContent(
        "Couldn't pin Peru: The server fell over",
      ),
    );
    expect(screen.getByRole('status')).toHaveTextContent("Couldn't pin Peru");
    expect(screen.getByRole('button', { name: 'Pin Peru' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('keeps focus on the pin button as its coffee moves', async () => {
    const server = serve([coffee('cof_b', 'Peru', '2026-02-01')]);
    renderShelf();
    await userEvent.click(await screen.findByRole('button', { name: 'Pin Peru' }));
    expect(within(group('Pinned')).getByRole('button', { name: 'Pin Peru' })).toHaveFocus();
    server.answer();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pin Peru' })).toHaveFocus());
  });

  it('ends where the last click left it, whatever order the answers arrive in', async () => {
    const server = serve([coffee('cof_b', 'Peru', '2026-02-01')]);
    renderShelf();
    const pin = await screen.findByRole('button', { name: 'Pin Peru' });
    await userEvent.click(pin);
    await userEvent.click(screen.getByRole('button', { name: 'Pin Peru' }));
    // The unpin is answered first, the pin last.
    server.answerAt(1);
    server.answerAt(0);
    await waitFor(() => expect(server.fetch).toHaveBeenCalledTimes(3));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByRole('button', { name: 'Pin Peru' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.queryByRole('region', { name: 'Pinned' })).toBeNull();
  });

  it('puts a new pin on top even when an existing pin looks later than now', async () => {
    serve([
      coffee('cof_a', 'Kenya', '2026-01-01', '2099-01-01T00:00:00.000Z'),
      coffee('cof_b', 'Peru', '2026-02-01'),
    ]);
    renderShelf();
    await userEvent.click(await screen.findByRole('button', { name: 'Pin Peru' }));
    expect(namesIn(group('Pinned'))).toEqual(['Peru', 'Kenya']);
  });

  it('tells screen readers where the coffee went', async () => {
    serve([coffee('cof_b', 'Peru', '2026-02-01')]);
    renderShelf();
    await userEvent.click(await screen.findByRole('button', { name: 'Pin Peru' }));
    expect(screen.getByRole('status')).toHaveTextContent('Peru pinned to the top');
    await userEvent.click(screen.getByRole('button', { name: 'Pin Peru' }));
    expect(screen.getByRole('status')).toHaveTextContent('Peru back on the shelf');
  });

  it('clears a failed pin’s message once something else works', async () => {
    const server = serve(
      [coffee('cof_b', 'Peru', '2026-02-01'), coffee('cof_c', 'Ethiopia', '2026-03-01')],
      { fail: true },
    );
    renderShelf();
    await userEvent.click(await screen.findByRole('button', { name: 'Pin Peru' }));
    server.answer();
    await waitFor(() => expect(document.querySelector('.banner')).not.toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'More for Ethiopia' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByText(/Couldn't pin Peru/)).toBeNull());
  });
});

describe('My coffees: the more menu', () => {
  it('opens a coffee to edit from its menu', async () => {
    serve([coffee('cof_b', 'Peru', '2026-02-01')]);
    function Editor() {
      const { pathname, state } = useLocation();
      return <p>{`${pathname} from ${(state as { from: string }).from}`}</p>;
    }
    render(
      <MemoryRouter initialEntries={['/coffees']}>
        <Routes>
          <Route path="/coffees" element={<Coffees />} />
          <Route path="/coffees/:id/edit" element={<Editor />} />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'More for Peru' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(await screen.findByText('/coffees/cof_b/edit from shelf')).toBeInTheDocument();
  });

  it('deletes a coffee from its menu', async () => {
    const server = serve([coffee('cof_b', 'Peru', '2026-02-01')]);
    renderShelf();
    await userEvent.click(await screen.findByRole('button', { name: 'More for Peru' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(server.fetch).toHaveBeenCalledWith(
      '/api/coffees/cof_b',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});

describe('My coffees: card and list views', () => {
  it('starts as cards, switches to a list, and keeps pinning and the menu', async () => {
    serve([
      coffee('cof_a', 'Kenya', '2026-01-01', '2026-04-01'),
      coffee('cof_b', 'Peru', '2026-02-01'),
    ]);
    const { container } = renderShelf();
    await screen.findByRole('region', { name: 'Pinned' });
    const views = screen.getByRole('group', { name: 'Show coffees as' });
    expect(within(views).getByRole('button', { name: 'Card view' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(container.querySelectorAll('.coffee-card')).toHaveLength(2);
    expect(container.querySelector('.shelf-sheet')).toBeNull();

    await userEvent.click(within(views).getByRole('button', { name: 'List view' }));
    expect(within(views).getByRole('button', { name: 'List view' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(container.querySelectorAll('.coffee-card')).toHaveLength(0);
    expect(container.querySelectorAll('.coffee-row')).toHaveLength(2);
    // One sheet holds every group; the cards had none.
    expect(container.querySelectorAll('.shelf-sheet')).toHaveLength(1);
    expect(container.querySelectorAll('.shelf-sheet .shelf-group')).toHaveLength(2);
    // Still in their groups, with their actions.
    expect(namesIn(group('Pinned'))).toEqual(['Kenya']);
    expect(namesIn(group('On the shelf'))).toEqual(['Peru']);
    expect(screen.getByRole('button', { name: 'Pin Peru' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'More for Peru' })).toBeTruthy();
  });

  it('comes back in the view it was left in', async () => {
    serve([coffee('cof_b', 'Peru', '2026-02-01')]);
    const first = renderShelf();
    await userEvent.click(await screen.findByRole('button', { name: 'List view' }));
    first.unmount();

    const { container } = renderShelf();
    await screen.findByRole('link', { name: 'Peru' });
    expect(screen.getByRole('button', { name: 'List view' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(container.querySelectorAll('.coffee-row')).toHaveLength(1);
  });
});

describe('My coffees: loading', () => {
  it('loads the first screenful of photos at once and the rest lazily', async () => {
    const withPhoto = (c: Coffee) => ({ ...c, photoUrl: `/api/photos/${c.id}` });
    serve([
      withPhoto(coffee('cof_a', 'Kenya', '2026-01-01', '2026-04-01')),
      withPhoto(coffee('cof_b', 'Peru', '2026-02-01')),
      withPhoto(coffee('cof_c', 'Ethiopia', '2026-03-01')),
      withPhoto(coffee('cof_d', 'Colombia', '2026-03-02')),
      withPhoto(coffee('cof_e', 'Brazil', '2026-01-15', null, '2026-03-10')),
    ]);
    const { container } = renderShelf();
    await screen.findByRole('region', { name: 'Pinned' });
    const loading = Object.fromEntries(
      [...container.querySelectorAll('img.coffee-photo')].map((img) => [
        img.getAttribute('src'),
        img.getAttribute('loading'),
      ]),
    );
    // Pinned first, then the shelf newest first, then finished: the finished bag is fifth.
    expect(loading).toEqual({
      '/api/photos/cof_a': 'eager',
      '/api/photos/cof_d': 'eager',
      '/api/photos/cof_c': 'eager',
      '/api/photos/cof_b': 'eager',
      '/api/photos/cof_e': 'lazy',
    });
  });

  it('does not call the shelf empty before the coffees arrive', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
    renderShelf();
    expect(screen.queryByText('Nothing on the shelf')).toBeNull();
  });

  it('says why when the coffees could not be loaded', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(500, { error: 'The server fell over' })),
    );
    renderShelf();
    expect(
      await screen.findByText(/Couldn't load your coffees: The server fell over/),
    ).toBeTruthy();
    expect(screen.queryByText('Nothing on the shelf')).toBeNull();
  });
});
