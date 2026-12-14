import { lazy, Suspense, type ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PageErrorBoundary from '../PageErrorBoundary';

// What a page's code failing to download looks like to React, in Chrome's words.
const Unreachable = lazy(() =>
  Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/x.js')),
);

function Broken(): ReactNode {
  throw new Error('a bug in the page');
}

function renderAt(page: ReactNode, { standalone = false } = {}) {
  return render(
    <MemoryRouter initialEntries={['/shots']}>
      <PageErrorBoundary standalone={standalone}>
        <Suspense fallback={<p>Loading</p>}>
          <Routes>
            <Route path="/shots" element={page} />
            <Route path="/coffees" element={<h1>Coffees</h1>} />
          </Routes>
        </Suspense>
      </PageErrorBoundary>
      <Link to="/coffees">Coffees</Link>
      <Link to="/shots">Shots</Link>
    </MemoryRouter>,
  );
}

describe('PageErrorBoundary', () => {
  beforeEach(() => {
    // React logs every caught error; the boundary is meant to catch these.
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('offers a reload when a page’s code fails to download', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    renderAt(<Unreachable />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "This page didn't load. Check your connection",
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('does not blame the connection when the page itself throws', () => {
    renderAt(<Broken />);
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong on this page');
    expect(screen.getByRole('alert')).not.toHaveTextContent('connection');
  });

  it('shows the next page once the reader moves on', async () => {
    renderAt(<Unreachable />);
    await screen.findByRole('alert');

    fireEvent.click(screen.getByRole('link', { name: 'Coffees' }));
    expect(await screen.findByRole('heading', { name: 'Coffees' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('pads the notice itself outside the shell, where no .main does', () => {
    const { container } = renderAt(<Broken />, { standalone: true });
    expect(container.querySelector('main.main [role="alert"]')).toBeTruthy();
  });
});
