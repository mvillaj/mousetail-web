import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Coffee } from '@brewlab/shared';
import { clearCache } from '../../lib/api';
import { shortDate } from '../../lib/format';
import CoffeeCard, { CoffeeRow } from '../CoffeeCard';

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
  finishedAt: null,
  bagOpenedAt: null,
  freezer: [],
  spareBags: [],
  photoUrl: null,
  ...over,
});

const show = (c: Coffee, props: { byline?: boolean; linked?: boolean } = {}) =>
  render(
    <MemoryRouter>
      <CoffeeCard coffee={c} {...props} />
    </MemoryRouter>,
  );

function photoIn(container: HTMLElement): HTMLImageElement {
  const img = container.querySelector<HTMLImageElement>('img.coffee-photo');
  if (!img) throw new Error('No photo');
  return img;
}

describe('CoffeeCard', () => {
  describe('before it is opened', () => {
    afterEach(() => {
      clearCache();
      vi.unstubAllGlobals();
    });

    it.each([
      ['it takes focus', (el: Element) => fireEvent.focus(el)],
      ['it is pressed', (el: Element) => fireEvent.pointerDown(el)],
    ])("starts loading the coffee's page when its link %s", (_, intend) => {
      const fetch = vi.fn(async (_url: string) => new Response('{}', { status: 200 }));
      vi.stubGlobal('fetch', fetch);
      show(coffee({ id: 'cof_9' }));
      intend(screen.getByRole('link', { name: 'Ethiopia Guji' }));
      return vi.waitFor(() =>
        expect(fetch.mock.calls.map(([url]) => url).sort()).toEqual([
          '/api/coffees/cof_9',
          '/api/shots?coffeeId=cof_9',
        ]),
      );
    });

    it('loads nothing for its own actions, which would throw the load away', () => {
      const fetch = vi.fn(async (_url: string) => new Response('{}', { status: 200 }));
      vi.stubGlobal('fetch', fetch);
      render(
        <MemoryRouter>
          <CoffeeCard coffee={coffee({ id: 'cof_9' })} corner={<button>Pin</button>} />
        </MemoryRouter>,
      );
      const pin = screen.getByRole('button', { name: 'Pin' });
      fireEvent.focus(pin);
      fireEvent.pointerDown(pin);
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  it('leads with the bag photo when there is one', () => {
    const { container } = show(coffee({ photoUrl: '/api/photos/abc' }));
    expect(container.querySelector('img.coffee-photo')).toHaveAttribute('src', '/api/photos/abc');
  });

  it('holds the photo back until it loads, so it fades in rather than pops', () => {
    const { container } = show(coffee({ photoUrl: '/api/photos/abc' }));
    const img = photoIn(container);
    expect(img).toHaveAttribute('data-pending');
    fireEvent.load(img);
    expect(img).not.toHaveAttribute('data-pending');
  });

  it('shows a photo that failed to load rather than an empty frame', () => {
    const { container } = show(coffee({ photoUrl: '/api/photos/abc' }));
    const img = photoIn(container);
    fireEvent.error(img);
    expect(img).not.toHaveAttribute('data-pending');
  });

  it('holds a replaced photo back again until the new one loads', () => {
    const { container, rerender } = show(coffee({ photoUrl: '/api/photos/abc' }));
    fireEvent.load(photoIn(container));
    rerender(
      <MemoryRouter>
        <CoffeeCard coffee={coffee({ photoUrl: '/api/photos/def' })} />
      </MemoryRouter>,
    );
    expect(container.querySelector('img.coffee-photo')).toHaveAttribute('data-pending');
  });

  describe('with the photo already in the cache', () => {
    afterEach(() => vi.restoreAllMocks());

    it('shows it at once, with no fade', () => {
      vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
      vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(800);
      const { container } = show(coffee({ photoUrl: '/api/photos/abc' }));
      expect(photoIn(container)).not.toHaveAttribute('data-pending');
    });
  });

  it('loads the photo lazily unless asked to load it at once', () => {
    const lazy = show(coffee({ photoUrl: '/api/photos/abc' }));
    expect(lazy.container.querySelector('img')).toHaveAttribute('loading', 'lazy');
    lazy.unmount();
    const { container } = render(
      <MemoryRouter>
        <CoffeeCard coffee={coffee({ photoUrl: '/api/photos/abc' })} eager />
      </MemoryRouter>,
    );
    const img = container.querySelector('img');
    expect(img).toHaveAttribute('loading', 'eager');
    expect(img).toHaveAttribute('fetchpriority', 'high');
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

  it('can show the coffee without linking to its page, for visitors who cannot open it', () => {
    show(coffee({}), { linked: false });
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByText('Ethiopia Guji')).toBeTruthy();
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
    expect(screen.getByText('by Sam')).toBeInTheDocument();
  });

  it('leaves the byline off by default', () => {
    show(coffee({ isPublic: true }));
    expect(screen.queryByText(/^by /)).toBeNull();
  });
});

describe('CoffeeCard dialed-in chip', () => {
  it('shows once three shots have been rated four stars or better', () => {
    show(coffee({ shotCount: 5, wellRatedShotCount: 3 }));
    expect(screen.getByText('Dialed in')).toBeInTheDocument();
    expect(screen.getByRole('tooltip')).toHaveTextContent('3 shots rated 4 stars or more');
  });

  it('sits on the photo with the steaming cup, not in the foot of the card', () => {
    const { container } = show(coffee({ shotCount: 5, wellRatedShotCount: 3 }));
    const chip = screen.getByText('Dialed in');
    expect(chip).toHaveClass('dialed-chip');
    expect(container.querySelector('.coffee-card-media')).toContainElement(chip);
    expect(chip.querySelector('svg.dialed-chip-cup')).not.toBeNull();
    expect(container.querySelector('.coffee-card-foot')).toBeNull();
  });

  it('is a button, so a keyboard reaches and presses it', () => {
    show(coffee({ shotCount: 5, wellRatedShotCount: 4 }));
    const chip = screen.getByRole('button', { name: 'Dialed in' });
    expect(chip).toHaveAttribute('type', 'button');
    chip.focus();
    expect(chip).toHaveFocus();
  });

  it('lets the steam rise while the card is hovered', () => {
    const { container } = show(coffee({ shotCount: 5, wellRatedShotCount: 3 }));
    const card = container.querySelector('.coffee-card')!;
    const cup = () => container.querySelector('.dialed-chip-cup');
    expect(cup()).not.toHaveAttribute('data-animating');
    fireEvent.pointerEnter(card);
    expect(cup()).toHaveAttribute('data-animating', 'true');
    fireEvent.pointerLeave(card);
    expect(cup()).not.toHaveAttribute('data-animating');
  });

  it('lets the steam rise while the card has keyboard focus', () => {
    const { container } = show(coffee({ shotCount: 5, wellRatedShotCount: 3 }));
    const cup = () => container.querySelector('.dialed-chip-cup');
    fireEvent.focus(screen.getByRole('link', { name: 'Ethiopia Guji' }));
    expect(cup()).toHaveAttribute('data-animating', 'true');
    fireEvent.blur(screen.getByRole('link', { name: 'Ethiopia Guji' }));
    expect(cup()).not.toHaveAttribute('data-animating');
  });

  it('is described by its tooltip, for screen readers', () => {
    show(coffee({ shotCount: 5, wellRatedShotCount: 3 }));
    expect(screen.getByText('Dialed in')).toHaveAccessibleDescription(
      '3 shots rated 4 stars or more',
    );
  });

  it('stays still if the chip appears while the card is already hovered', () => {
    const { container, rerender } = show(coffee({ shotCount: 5, wellRatedShotCount: 3 }));
    fireEvent.pointerEnter(container.querySelector('.coffee-card')!);
    rerender(
      <MemoryRouter>
        <CoffeeCard coffee={coffee({ shotCount: 5, wellRatedShotCount: 2 })} />
      </MemoryRouter>,
    );
    fireEvent.pointerLeave(container.querySelector('.coffee-card')!);
    rerender(
      <MemoryRouter>
        <CoffeeCard coffee={coffee({ shotCount: 5, wellRatedShotCount: 3 })} />
      </MemoryRouter>,
    );
    expect(container.querySelector('.dialed-chip-cup')).not.toHaveAttribute('data-animating');
  });

  describe('clicked', () => {
    afterEach(() => vi.unstubAllGlobals());
    const withHover = (hover: boolean) =>
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query === '(hover: hover)' ? hover : false,
        media: query,
      }));
    const showRoutes = () =>
      render(
        <MemoryRouter initialEntries={['/explore']}>
          <Routes>
            <Route
              path="/explore"
              element={<CoffeeCard coffee={coffee({ shotCount: 5, wellRatedShotCount: 3 })} />}
            />
            <Route path="/coffees/:id" element={<p>Coffee page</p>} />
          </Routes>
        </MemoryRouter>,
      );

    it('opens the coffee with a mouse, as the photo under it would', () => {
      withHover(true);
      showRoutes();
      fireEvent.click(screen.getByText('Dialed in'));
      expect(screen.getByText('Coffee page')).toBeInTheDocument();
    });

    it('opens the coffee from the keyboard too', async () => {
      withHover(true);
      showRoutes();
      screen.getByRole('button', { name: 'Dialed in' }).focus();
      await userEvent.keyboard('{Enter}');
      expect(screen.getByText('Coffee page')).toBeInTheDocument();
    });

    it('stays put on a touch screen, so a tap can show why', () => {
      withHover(false);
      showRoutes();
      fireEvent.click(screen.getByText('Dialed in'));
      expect(screen.queryByText('Coffee page')).toBeNull();
    });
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

describe('spare bags', () => {
  const spare = (id: string, frozenOn: string | null = null) => ({
    id,
    roastDate: '2026-12-01',
    addedAt: '2026-12-02T08:00:00Z',
    freezer: frozenOn ? [{ id: `frz_${id}`, frozenOn, thawedOn: null }] : [],
  });

  it('counts every bag, the open one with its spares', () => {
    show(coffee({ spareBags: [spare('a')] }));
    const badge = screen.getByRole('img', { name: '2 bags: the open one and 1 spare' });
    expect(badge).toHaveTextContent(/^2$/);
    expect(badge).not.toHaveClass('is-frozen');
  });

  it('says how many spares are frozen', () => {
    show(coffee({ spareBags: [spare('a', '2026-12-03'), spare('b')] }));
    expect(
      screen.getByRole('img', { name: '3 bags: the open one and 2 spares, 1 in the freezer' }),
    ).toHaveTextContent(/^3$/);
  });

  it('turns blue only when every bag is frozen, the open one too', () => {
    const spares = [spare('a', '2026-12-03'), spare('b', '2026-12-04')];
    const name = '3 bags: the open one and 2 spares, all in the freezer';
    const { unmount } = show(coffee({ spareBags: spares }));
    expect(screen.getByRole('img', { name })).not.toHaveClass('is-frozen');
    unmount();
    show(
      coffee({
        spareBags: spares,
        freezer: [{ id: 'frz_open', frozenOn: '2026-12-05', thawedOn: null }],
      }),
    );
    expect(screen.getByRole('img', { name })).toHaveClass('is-frozen');
  });

  it('counts only the spares once the bag is finished', () => {
    show(coffee({ finishedAt: '2026-12-10T08:00:00Z', spareBags: [spare('a', '2026-12-03')] }));
    expect(screen.getByText(/^Finished /)).toBeInTheDocument();
    const badge = screen.getByRole('img', { name: '1 spare bag, in the freezer' });
    expect(badge).toHaveTextContent(/^1$/);
    expect(badge).toHaveClass('is-frozen');
  });

  it('says nothing without spares', () => {
    show(coffee({}));
    expect(screen.queryByRole('img', { name: /bag/ })).toBeNull();
  });
});

describe('the off-roast tag', () => {
  const DAY = 86400_000;
  const roastedDaysAgo = (n: number) => new Date(Date.now() - n * DAY).toLocaleDateString('en-CA');
  const tag = (days: number, roastLevel: Coffee['roastLevel']) => {
    show(coffee({ roastDate: roastedDaysAgo(days), roastLevel }));
    return screen.getByText(/off roast$/);
  };

  it("follows the roast level's peak window, like the coffee page", () => {
    // Dark closes at day 18: past its best, though under the old 30-day rule.
    expect(tag(25, 'dark')).toHaveClass('tag', 'bad');
  });

  it('keeps a light roast in its window past 30 days', () => {
    expect(tag(35, 'light')).toHaveClass('tag', 'good');
  });

  it('reads a roast date ahead of today as roasted today', () => {
    expect(tag(-3, 'medium')).toHaveTextContent('0d off roast');
  });
  it('leaves freezer time out of the age', () => {
    show(
      coffee({
        roastDate: roastedDaysAgo(20),
        roastLevel: 'medium',
        freezer: [{ id: 'frz_1', frozenOn: roastedDaysAgo(15), thawedOn: roastedDaysAgo(5) }],
      }),
    );
    expect(screen.getByText(/off roast$/)).toHaveTextContent('10d off roast');
  });

  it('shows when a frozen bag went in, instead of its age', () => {
    show(
      coffee({
        roastDate: roastedDaysAgo(20),
        freezer: [{ id: 'frz_1', frozenOn: '2026-11-20', thawedOn: null }],
      }),
    );
    expect(screen.queryByText(/off roast$/)).toBeNull();
    expect(screen.getByText(/^Frozen /)).toHaveTextContent(`Frozen ${shortDate('2026-11-20')}`);
  });
});

describe('CoffeeRow', () => {
  const DAY = 86400_000;
  const roastedDaysAgo = (n: number) => new Date(Date.now() - n * DAY).toLocaleDateString('en-CA');
  const row = (c: Coffee, corner?: React.ReactNode) =>
    render(
      <MemoryRouter>
        <CoffeeRow coffee={c} corner={corner} />
      </MemoryRouter>,
    ).container.querySelector('.coffee-row') as HTMLElement;

  it('names the coffee as its link, with the roaster under it', () => {
    row(coffee({ name: 'Kenya Kiambu AA', roaster: 'Square Mile', origin: 'Kenya' }));
    expect(screen.getByRole('link', { name: 'Kenya Kiambu AA' })).toHaveAttribute(
      'href',
      '/coffees/cof_1',
    );
    expect(screen.getByText('Square Mile · Kenya')).toBeTruthy();
  });

  it('says the age and the freshness in words, not only colour', () => {
    const el = row(coffee({ roastDate: roastedDaysAgo(25), roastLevel: 'dark' }));
    expect(el.querySelector('.coffee-row-state')).toHaveTextContent(
      '25 days off roastPast its best',
    );
    expect(el.querySelector('.coffee-row-state')).toHaveClass('is-past');
  });

  it('counts one day as a day', () => {
    row(coffee({ roastDate: roastedDaysAgo(1), roastLevel: 'medium' }));
    expect(screen.getByText(/off roast/)).toHaveTextContent('1 day off roast');
  });

  it('says so plainly when there is no roast date', () => {
    const el = row(coffee({ roastDate: null }));
    expect(screen.getByText('No roast date')).toBeTruthy();
    expect(el.querySelector('.coffee-row-state svg')).toBeNull();
  });

  it('shows a frozen bag by the day it went in, not its age', () => {
    row(
      coffee({
        roastDate: roastedDaysAgo(20),
        freezer: [{ id: 'frz_1', frozenOn: '2026-11-20', thawedOn: null }],
      }),
    );
    expect(screen.queryByText(/off roast/)).toBeNull();
    expect(screen.getByText(`Frozen ${shortDate('2026-11-20')}`)).toBeTruthy();
  });

  it('shows a finished bag with the day it ran out', () => {
    row(coffee({ finishedAt: '2026-12-10T08:00:00Z' }));
    expect(screen.getByText(`Finished ${shortDate('2026-12-10T08:00:00Z')}`)).toBeTruthy();
  });

  it('counts the bags with the bag icon, and leaves a lone bag uncounted', () => {
    const lone = row(coffee({}));
    expect(lone.querySelector('.coffee-row-bags')).toBeNull();
    const spare = { id: 'a', roastDate: null, addedAt: '2026-12-02T08:00:00Z', freezer: [] };
    row(coffee({ spareBags: [spare] }));
    expect(screen.getByRole('img', { name: '2 bags: the open one and 1 spare' })).toHaveTextContent(
      '2',
    );
  });

  it('leaves out the status row when the coffee is neither dialed in nor shared', () => {
    expect(row(coffee({})).querySelector('.coffee-row-marks')).toBeNull();
  });

  it('marks a shared coffee and keeps its actions at the end', () => {
    const el = row(
      coffee({ isPublic: true }),
      <button type="button" aria-label="More for Ethiopia Guji" />,
    );
    expect(screen.getByText('Shared')).toBeTruthy();
    expect(el.querySelector('.coffee-row-actions')).toContainElement(
      screen.getByRole('button', { name: 'More for Ethiopia Guji' }),
    );
  });
});
