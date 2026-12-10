import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Grinders from '../Grinders';

const renderPage = () =>
  render(
    <MemoryRouter>
      <Grinders />
    </MemoryRouter>,
  );

afterEach(() => vi.unstubAllGlobals());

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
