import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigationType } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Coffee } from '@brewlab/shared';
import { clearCache } from '../../lib/api';
import AddCoffee from '../AddCoffee';
import EditCoffee from '../EditCoffee';

vi.mock('../../lib/auth', () => ({ useAuth: () => ({ user: { id: 'usr_1' } }) }));

const COFFEE = {
  id: 'cof_1',
  ownerId: 'usr_1',
  name: 'Kenya Kiambu',
  roaster: 'Roastery',
  tastingNotes: [],
  isPublic: false,
  photoUrl: null,
} as unknown as Coffee;

function serve(coffee = COFFEE) {
  const fetch = vi.fn(
    async (_url: string, init?: RequestInit) =>
      new Response(JSON.stringify({ ...coffee, ...JSON.parse(String(init?.body ?? '{}')) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function Place({ name }: { name: string }) {
  return <p>{`${name} by ${useNavigationType()}`}</p>;
}

type Entry = string | { pathname: string; state: unknown };
function visit(...entries: Entry[]) {
  render(
    <MemoryRouter initialEntries={entries}>
      <Routes>
        <Route path="/coffees" element={<Place name="Shelf" />} />
        <Route path="/coffees/new" element={<AddCoffee />} />
        <Route path="/coffees/:id" element={<Place name="Coffee" />} />
        <Route path="/coffees/:id/edit" element={<EditCoffee />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  clearCache();
  vi.unstubAllGlobals();
});

describe('Adding a coffee', () => {
  it('opens the new coffee in place of the form', async () => {
    serve();
    visit('/coffees', '/coffees/new');
    await userEvent.type(screen.getByLabelText('Coffee name'), 'Kenya Kiambu');
    await userEvent.type(screen.getByLabelText('Roaster'), 'Roastery');
    await userEvent.click(screen.getByRole('button', { name: 'Add coffee' }));
    expect(await screen.findByText('Coffee by REPLACE')).toBeInTheDocument();
  });

  it('asks before leaving a coffee that was started, and not before', async () => {
    serve();
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    visit('/coffees/new');
    await userEvent.type(screen.getByLabelText('Coffee name'), 'K');
    await userEvent.click(screen.getAllByRole('link', { name: /coffees/ })[0]);
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByLabelText('Coffee name')).toHaveValue('K');

    await userEvent.clear(screen.getByLabelText('Coffee name'));
    await userEvent.click(screen.getAllByRole('link', { name: /coffees/ })[0]);
    expect(confirm).toHaveBeenCalledOnce();
    expect(await screen.findByText('Shelf by PUSH')).toBeInTheDocument();
  });
});

describe('Editing a coffee', () => {
  it('saves and goes back to the shelf it was opened from', async () => {
    const fetch = serve();
    visit('/coffees', { pathname: '/coffees/cof_1/edit', state: { from: 'shelf' } });
    const name = await screen.findByLabelText('Coffee name');
    expect(name).toHaveValue('Kenya Kiambu');
    await userEvent.type(name, ' AA');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Shelf by POP')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(
      '/api/coffees/cof_1',
      expect.objectContaining({ method: 'PATCH' }),
    );
  });

  it('opened by its address, saves to the coffee’s own page', async () => {
    serve();
    visit('/coffees/cof_1/edit');
    await userEvent.click(await screen.findByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Coffee by REPLACE')).toBeInTheDocument();
  });

  it("shows someone else's coffee instead of a form", async () => {
    serve({ ...COFFEE, ownerId: 'usr_2' });
    visit('/coffees/cof_1/edit');
    await waitFor(() => expect(screen.getByText('Coffee by REPLACE')).toBeInTheDocument());
  });
});
