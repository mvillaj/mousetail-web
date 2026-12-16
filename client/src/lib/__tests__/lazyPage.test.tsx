import { Suspense } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PageErrorBoundary from '../../components/PageErrorBoundary';
import { lazyPage } from '../lazyPage';

function Shots() {
  return <h1>Shots</h1>;
}

describe('lazyPage', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const FAILED = new TypeError('Failed to fetch dynamically imported module');

  function renderShots(LazyShots: ReturnType<typeof lazyPage>) {
    render(
      <MemoryRouter initialEntries={['/shots']}>
        <PageErrorBoundary>
          <Suspense fallback={<p>Loading</p>}>
            <Routes>
              <Route path="/shots" element={<LazyShots />} />
              <Route path="/" element={<h1>Home</h1>} />
            </Routes>
          </Suspense>
        </PageErrorBoundary>
        <Link to="/">Home</Link>
        <Link to="/shots">Shots</Link>
      </MemoryRouter>,
    );
  }

  async function leaveAndComeBack() {
    fireEvent.click(screen.getByRole('link', { name: 'Home' }));
    await screen.findByRole('heading', { name: 'Home' });
    fireEvent.click(screen.getByRole('link', { name: 'Shots' }));
  }

  it('downloads again on the next visit after a failed download', async () => {
    const load = vi
      .fn<() => Promise<{ default: typeof Shots }>>()
      .mockRejectedValueOnce(FAILED)
      .mockResolvedValue({ default: Shots });
    renderShots(lazyPage(load));
    await screen.findByRole('alert');

    await leaveAndComeBack();
    expect(await screen.findByRole('heading', { name: 'Shots' })).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(2);
  });

  // Renewing inside the failed render would download, fail and render again without end.
  it('tries once per visit while the download keeps failing', async () => {
    const load = vi.fn<() => Promise<{ default: typeof Shots }>>().mockRejectedValue(FAILED);
    renderShots(lazyPage(load));
    await screen.findByRole('alert');
    await new Promise((done) => setTimeout(done, 50));
    expect(load).toHaveBeenCalledOnce();

    await leaveAndComeBack();
    expect(await screen.findByRole('alert')).toBeTruthy();
    await new Promise((done) => setTimeout(done, 50));
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('downloads a page once when it loads', async () => {
    const load = vi.fn(() => Promise.resolve({ default: Shots }));
    const LazyShots = lazyPage(load);
    const { unmount } = render(
      <Suspense fallback={null}>
        <LazyShots />
      </Suspense>,
    );
    await screen.findByRole('heading', { name: 'Shots' });
    unmount();

    render(
      <Suspense fallback={null}>
        <LazyShots />
      </Suspense>,
    );
    await screen.findByRole('heading', { name: 'Shots' });
    expect(load).toHaveBeenCalledOnce();
  });

  // A reload onto the page downloads it during sign-in; the first draw MUST NOT download it again.
  it('draws from the download a preload started', async () => {
    const load = vi.fn(() => Promise.resolve({ default: Shots }));
    const LazyShots = lazyPage(load);
    LazyShots.preload();
    renderShots(LazyShots);
    await screen.findByRole('heading', { name: 'Shots' });
    expect(load).toHaveBeenCalledOnce();
  });

  it('shows a failed preload as a failed download, and downloads again next visit', async () => {
    const load = vi
      .fn<() => Promise<{ default: typeof Shots }>>()
      .mockRejectedValueOnce(FAILED)
      .mockResolvedValue({ default: Shots });
    const LazyShots = lazyPage(load);
    LazyShots.preload();
    renderShots(LazyShots);
    await screen.findByRole('alert');
    expect(load).toHaveBeenCalledOnce();

    await leaveAndComeBack();
    expect(await screen.findByRole('heading', { name: 'Shots' })).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(2);
  });
});
