import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { PageSkeleton } from '../PageSkeleton';

vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ user: { id: 'usr_1', displayName: 'Ada Lovelace' } }),
}));

const drawAt = (pathname: string) =>
  render(
    <MemoryRouter>
      <PageSkeleton pathname={pathname} />
    </MemoryRouter>,
  );

describe('PageSkeleton', () => {
  it.each([
    ['/', /, Ada$/],
    ['/coffees', /^My coffees$/],
    ['/shots', /^Shot log$/],
  ])('draws the page at %s under its own heading', (pathname, heading) => {
    drawAt(pathname);
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeTruthy();
  });

  it('draws a shot under the back link to the log', () => {
    drawAt('/shots/shot_1');
    expect(screen.getByRole('link', { name: 'Shot log' })).toHaveAttribute('href', '/shots');
    expect(document.querySelector('.shot-page')).toBeTruthy();
  });

  it('draws a coffee in its sheet', () => {
    drawAt('/coffees/cof_1');
    expect(document.querySelector('.bag-page')).toBeTruthy();
  });

  it('draws one coffee card at least per column, and a log entry per row', () => {
    drawAt('/coffees');
    expect(document.querySelectorAll('.coffee-card').length).toBeGreaterThanOrEqual(3);
    drawAt('/shots');
    expect(document.querySelectorAll('.logbook-table tr.clickable').length).toBeGreaterThanOrEqual(
      3,
    );
  });

  // Most shelves open under a label; drawn late, it would push every card down.
  it("holds a shelf label's place above the coffee cards", () => {
    drawAt('/coffees');
    expect(document.querySelector('.shelf-group > .shelf-label .skeleton-text')).toBeTruthy();
  });

  it('falls back to bars for a page with no layout of its own', () => {
    drawAt('/explore');
    expect(screen.queryByRole('heading')).toBeNull();
    expect(document.querySelector('.skel-card')).toBeTruthy();
  });
});
