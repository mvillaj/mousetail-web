import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageSkeleton } from '../PageSkeleton';

const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ user: session.signedIn ? { id: 'usr_1', displayName: 'Ada Lovelace' } : null }),
}));

const drawAt = (pathname: string) =>
  render(
    <MemoryRouter initialEntries={[pathname]}>
      <PageSkeleton pathname={pathname.split('?')[0]} />
    </MemoryRouter>,
  );

afterEach(() => {
  localStorage.clear();
  session.signedIn = true;
});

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

  it('draws the shelf as rows when it was last left as a list', () => {
    localStorage.setItem('brewlab.coffeesView', 'list');
    drawAt('/coffees');
    expect(document.querySelectorAll('.shelf-sheet .coffee-row').length).toBeGreaterThanOrEqual(3);
    expect(document.querySelector('.coffee-card')).toBeNull();
    expect(screen.getByRole('button', { name: 'List view' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  // Most shelves open under a label; drawn late, it would push every card down.
  it("holds a shelf label's place above the coffee cards", () => {
    drawAt('/coffees');
    expect(document.querySelector('.shelf-group > .shelf-label .skeleton-text')).toBeTruthy();
  });

  it('draws Explore signed out as its heading, filters, banner and bylined cards', () => {
    session.signedIn = false;
    drawAt('/explore');
    expect(screen.getByRole('heading', { level: 1, name: 'Explore' })).toBeTruthy();
    expect(screen.getByPlaceholderText(/Search roaster/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Profiles' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeTruthy();
    expect(document.querySelector('.shelf-grid .coffee-card .skeleton-photo')).toBeTruthy();
    expect(document.querySelector('.coffee-card-meta.faint .skeleton-text')).toBeTruthy();
    expect(document.querySelector('.skel-card')).toBeNull();
  });

  it('draws the profiles tab of Explore signed out as profile cards', () => {
    session.signedIn = false;
    drawAt('/explore?tab=profiles');
    expect(
      screen.getByText('Discover coffees and brew profiles shared by other users.'),
    ).toBeTruthy();
    expect(document.querySelector('.shelf-grid')).toBeNull();
    expect(
      document.querySelector('.profile-recipes > .profile-recipe .skeleton-block'),
    ).toBeTruthy();
    expect(screen.queryByPlaceholderText(/Search roaster/)).toBeNull();
  });

  it('falls back to bars for a page with no layout of its own', () => {
    drawAt('/explore');
    expect(screen.queryByRole('heading')).toBeNull();
    expect(document.querySelector('.skel-card')).toBeTruthy();
  });
});
