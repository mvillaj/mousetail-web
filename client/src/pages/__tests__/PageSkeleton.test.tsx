import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageSkeleton } from '../PageSkeleton';

const session = vi.hoisted(() => ({
  signedIn: true,
  userLoaded: true,
  bench: null as string | null,
}));
vi.mock('../../lib/machines', () => ({
  useMachines: () => ({
    ready: session.bench != null,
    capabilities: { profiling: session.bench ?? 'none' },
  }),
}));
vi.mock('../../lib/auth', () => ({
  useAuth: () => ({
    signedIn: session.signedIn,
    user:
      session.signedIn && session.userLoaded ? { id: 'usr_1', displayName: 'Ada Lovelace' } : null,
  }),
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
  session.userLoaded = true;
  session.bench = null;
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

  it('draws a coffee as its heading, sheet, dial-in and shots', () => {
    drawAt('/coffees/cof_1');
    expect(screen.getByRole('link', { name: 'My coffees' })).toHaveAttribute('href', '/coffees');
    expect(document.querySelector('.bag-sheet')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Dialing in' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Shots by bag' })).toBeTruthy();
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

  it('draws My profiles as its heading, new-profile button and sync-footed cards', () => {
    drawAt('/profiles');
    expect(screen.getByRole('heading', { level: 1, name: 'Brew profiles' })).toBeTruthy();
    expect(screen.getByText('New profile')).toBeTruthy();
    expect(
      document.querySelector('.profile-recipes > .profile-recipe .skeleton-block'),
    ).toBeTruthy();
    expect(
      document.querySelector('.profile-recipe > .profile-recipe-foot .skeleton-text'),
    ).toBeTruthy();
    expect(document.querySelector('.skel-card')).toBeNull();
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
    expect(screen.queryByText('Clone')).toBeNull();
  });

  it('draws Explore for a signed-in visitor whose user is still loading, with no sign-in banner', () => {
    session.userLoaded = false;
    drawAt('/explore');
    expect(screen.getByRole('heading', { level: 1, name: 'Explore' })).toBeTruthy();
    expect(screen.getByText('Hide mine')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Profiles' })).toBeNull();
    expect(document.querySelector('.shelf-grid .coffee-card .skeleton-photo')).toBeTruthy();
  });

  it('draws the profiles tab of Explore signed in, tabs included', () => {
    drawAt('/explore?tab=profiles');
    expect(screen.getByRole('button', { name: 'Profiles' })).toBeTruthy();
    expect(screen.queryByText('Hide mine')).toBeNull();
    expect(document.querySelector('.profile-recipes > .profile-recipe')).toBeTruthy();
    expect(
      document.querySelector('.profile-recipe > .profile-recipe-plot .profile-recipe-ticks'),
    ).toBeTruthy();
    expect(screen.getAllByText('Clone').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Send to Fellow').length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
  });

  it('draws Explore as it will be once the bench is loaded: tabs with Profiles, none without', () => {
    session.bench = 'pressure';
    drawAt('/explore');
    expect(screen.getByRole('button', { name: 'Profiles' })).toBeTruthy();
    expect(screen.getByText('Hide mine')).toBeTruthy();
    expect(
      screen.getByText('Discover coffees and brew profiles shared by other users.'),
    ).toBeTruthy();
  });

  it('draws Explore on Coffees for a loaded bench that cannot run profiles, whatever the address says', () => {
    session.bench = 'none';
    drawAt('/explore?tab=profiles');
    expect(screen.queryByRole('button', { name: 'Profiles' })).toBeNull();
    expect(document.querySelector('.shelf-grid .coffee-card')).toBeTruthy();
    expect(document.querySelector('.profile-recipes')).toBeNull();
  });

  it('falls back to bars for a page with no layout of its own', () => {
    drawAt('/grinders');
    expect(screen.queryByRole('heading')).toBeNull();
    expect(document.querySelector('.skel-card')).toBeTruthy();
  });
});
