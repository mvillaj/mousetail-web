import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { Coffee } from '@brewlab/shared';
import CoffeeCard from '../CoffeeCard';

const coffee = (over: Partial<Coffee>): Coffee => ({
  id: 'cof_1',
  ownerId: 'usr_1',
  ownerName: 'Sam',
  name: 'Ethiopia Guji',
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
  createdAt: '2026-10-11T00:00:00Z',
  pinnedAt: null,
  photoUrl: null,
  ...over,
});

const show = (c: Coffee, props: { byline?: boolean } = {}) =>
  render(
    <MemoryRouter>
      <CoffeeCard coffee={c} {...props} />
    </MemoryRouter>,
  );

describe('CoffeeCard', () => {
  it('leads with the bag photo when there is one', () => {
    const { container } = show(coffee({ photoUrl: '/api/photos/abc' }));
    expect(container.querySelector('img.coffee-photo')).toHaveAttribute('src', '/api/photos/abc');
  });

  it("stands in a tile in the roast's colour, with the roaster's initial, when there isn't", () => {
    const { container } = show(coffee({ roaster: 'onyx', roastLevel: 'medium-dark' }));
    const tile = container.querySelector('.coffee-photo-empty');
    expect(tile).toHaveAttribute('data-roast', 'medium-dark');
    expect(tile).toHaveTextContent('O');
    expect(container.querySelector('img')).toBeNull();
  });

  it('links to the coffee once for screen readers, by its name', () => {
    show(coffee({}));
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Ethiopia Guji' })).toHaveAttribute(
      'href',
      '/coffees/cof_1',
    );
  });

  it('says what the bag is on one line, skipping what is unknown', () => {
    show(coffee({ roaster: 'Onyx', origin: 'Kenya', process: 'washed', roastLevel: 'light' }));
    expect(screen.getByText('Onyx · Kenya · washed · light roast')).toBeInTheDocument();
  });

  it('puts the region beside its origin', () => {
    show(coffee({ roaster: 'Sey', origin: 'Colombia', region: 'Huila', process: 'anaerobic' }));
    expect(screen.getByText('Sey · Colombia, Huila · anaerobic')).toBeInTheDocument();
  });

  it('keeps tasting notes and shot counts for the coffee’s own page', () => {
    show(coffee({ tastingNotes: ['peach'], shotCount: 4, avgRating: 4.5 }));
    expect(screen.queryByText(/peach/)).toBeNull();
    expect(screen.queryByText(/4 shots/)).toBeNull();
  });

  it('marks a shared coffee, and names who shared it where asked', () => {
    show(coffee({ isPublic: true, cloneCount: 2 }), { byline: true });
    expect(screen.getByText('Shared')).toBeInTheDocument();
    expect(screen.getByText('by Sam · cloned 2×')).toBeInTheDocument();
  });

  it('leaves the byline off by default', () => {
    show(coffee({ isPublic: true }));
    expect(screen.queryByText(/^by /)).toBeNull();
  });
});

describe('CoffeeCard dialed-in stamp', () => {
  it('shows once three shots have been rated four stars or better', () => {
    show(coffee({ shotCount: 5, wellRatedShotCount: 3 }));
    expect(screen.getByText('Dialed in')).toBeInTheDocument();
    expect(screen.getByRole('tooltip')).toHaveTextContent('3 shots rated 4 stars or more');
  });

  it('stays off with fewer than three', () => {
    show(coffee({ shotCount: 5, wellRatedShotCount: 2 }));
    expect(screen.queryByText('Dialed in')).not.toBeInTheDocument();
  });

  it('stays off when the count is unknown', () => {
    show(coffee({ shotCount: 5 }));
    expect(screen.queryByText('Dialed in')).not.toBeInTheDocument();
  });
});
