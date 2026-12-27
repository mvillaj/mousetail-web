import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOADING_DELAY_MS } from '../../hooks/useDelayPassed';
import { ThemeProvider } from '../../lib/theme';
import Dashboard from '../Dashboard';

vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ user: { id: 'usr_1', displayName: 'Ada Lovelace' } }),
}));

// What each endpoint has answered so far. Null data with no error is still loading.
let answers: Record<string, unknown> = {};
let errors: Record<string, string> = {};
vi.mock('../../lib/api', () => ({
  useApi: (path: string) => ({
    data: path in answers ? answers[path] : null,
    error: errors[path] ?? null,
    loading: !(path in answers) && !(path in errors),
    reload: vi.fn(),
    setData: vi.fn(),
  }),
}));

const loaded = {
  '/shots?limit=200': [],
  '/shots/meta/stats': {
    total: 0,
    avgRating: null,
    avgTimeS: null,
    avgRatio: null,
    goodShots: 0,
    activeDaysLast30: 0,
  },
  '/coffees': [],
  '/grinders': [],
  '/profiles': [],
};

const page = () => (
  <MemoryRouter>
    <ThemeProvider>
      <Dashboard />
    </ThemeProvider>
  </MemoryRouter>
);
const renderPage = () => render(page());

beforeEach(() => {
  vi.useFakeTimers();
  answers = {};
  errors = {};
});

afterEach(() => {
  vi.useRealTimers();
});

// Placeholders that grew into full cards pushed the page down on every reload.
describe('Dashboard first load', () => {
  it('shows only the greeting while a quick load is in flight', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: /, Ada$/ })).toBeTruthy();
    expect(screen.queryByText('Loading your last shot…')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Recent shots' })).toBeNull();
  });

  it('brings in the placeholders once the load runs long', () => {
    renderPage();
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByRole('status')).toHaveTextContent('Loading your shots');
  });

  it('waits for the stats too, so their strip never slots in between the cards', () => {
    answers = { ...loaded };
    delete answers['/shots/meta/stats'];
    renderPage();
    expect(screen.queryByRole('heading', { name: 'Recent shots' })).toBeNull();
  });

  it("holds the stats strip's place on a slow load, so Recent shots never drops", () => {
    renderPage();
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    const pending = document.querySelector('.dash-summary.is-pending');
    expect(pending).toBeTruthy();
    expect(pending?.getAttribute('aria-hidden')).toBe('true');
    // The placeholders are hidden from screen readers; aria-busy holds the card's height.
    expect(document.querySelector('.dialin-card[aria-busy="true"]')).toBeTruthy();
  });

  it('drops the stats placeholder once the shots say there is nothing to total', () => {
    answers = { ...loaded };
    delete answers['/shots/meta/stats'];
    renderPage();
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(document.querySelector('.dash-summary.is-pending')).toBeNull();
  });

  it('keeps the stats placeholder while shots are in but their totals are not', () => {
    answers = {
      ...loaded,
      '/shots?limit=200': [
        {
          id: 'shot_1',
          coffeeId: null,
          coffeeName: null,
          brewedAt: new Date().toISOString(),
          doseG: 18,
          yieldG: 36,
          shotTimeS: 28,
          grindSetting: 12,
          rating: 4,
          tasteBalance: 0,
          flavourNotes: [],
        },
      ],
    };
    delete answers['/shots/meta/stats'];
    renderPage();
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(document.querySelector('.dash-summary.is-pending')).toBeTruthy();
  });

  it('draws the cards at full size once everything is in', () => {
    answers = { ...loaded };
    renderPage();
    expect(screen.getByRole('heading', { name: 'Pull your first shot' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Recent shots' })).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(document.querySelector('.dash-summary.is-pending')).toBeNull();
  });
});

describe('Dashboard coach and finished bags', () => {
  const pull = (id: string, coffeeId: string, coffeeName: string, hoursAgo: number) => ({
    id,
    coffeeId,
    coffeeName,
    brewedAt: new Date(Date.now() - hoursAgo * 3600_000).toISOString(),
    doseG: 18,
    yieldG: 36,
    shotTimeS: 28,
    grindSetting: 12,
    rating: 4,
    tasteBalance: 0,
    flavourNotes: [],
  });
  const stats = { ...loaded['/shots/meta/stats'], total: 2 };

  it('waits for the coffees, so it never advises on a finished bag first', () => {
    answers = {
      ...loaded,
      '/shots/meta/stats': stats,
      '/shots?limit=200': [
        pull('s_done', 'cof_done', 'Done Bag', 1),
        pull('s_open', 'cof_open', 'Open Bag', 5),
      ],
    };
    delete answers['/coffees'];
    const { rerender } = renderPage();
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByRole('status')).toHaveTextContent('Loading your shots');
    expect(screen.queryByRole('region', { name: 'What to change next' })).toBeNull();

    answers['/coffees'] = [
      { id: 'cof_done', finishedAt: new Date().toISOString(), freezer: [] },
      { id: 'cof_open', finishedAt: null, freezer: [] },
    ];
    rerender(page());
    expect(screen.getByRole('heading', { name: 'Dialing in Open Bag' })).toBeTruthy();
  });

  it('still coaches when the coffees fail to load, and says why the bag may be wrong', () => {
    answers = {
      ...loaded,
      '/shots/meta/stats': stats,
      '/shots?limit=200': [pull('s_open', 'cof_open', 'Open Bag', 5)],
    };
    delete answers['/coffees'];
    errors = { '/coffees': 'Request failed (500)' };
    renderPage();
    expect(screen.getByRole('heading', { name: 'Dialing in Open Bag' })).toBeTruthy();
    expect(
      screen.getByText(/Couldn't load your coffees, .*: Request failed \(500\)$/),
    ).toBeTruthy();
  });

  it('labels the brewing days as a rolling month, not the calendar one', () => {
    answers = {
      ...loaded,
      '/shots/meta/stats': { ...stats, activeDaysLast30: 20 },
      '/shots?limit=200': [pull('s_open', 'cof_open', 'Open Bag', 5)],
    };
    renderPage();
    expect(document.querySelector('.dash-summary')).toHaveTextContent(
      '20days brewing in the past month',
    );
  });

  it('counts one shot and one day in the singular', () => {
    answers = {
      ...loaded,
      '/shots/meta/stats': { ...stats, total: 1, activeDaysLast30: 1 },
      '/shots?limit=200': [pull('s_open', 'cof_open', 'Open Bag', 5)],
    };
    renderPage();
    const totals = document.querySelector('.dash-summary');
    expect(totals).toHaveTextContent('1shot logged');
    expect(totals).toHaveTextContent('1day brewing in the past month');
  });

  it('still offers to log a shot when the shots fail', () => {
    answers = { ...loaded };
    delete answers['/shots?limit=200'];
    errors = { '/shots?limit=200': 'Request failed (500)' };
    renderPage();
    const coach = screen.getByText(/The coach needs your shots/).closest('section') as HTMLElement;
    expect(within(coach).getByRole('link', { name: 'Log a shot' })).toHaveAttribute('href', '/log');
  });

  it('names the totals when only they fail', () => {
    answers = {
      ...loaded,
      '/shots?limit=200': [pull('s_open', 'cof_open', 'Open Bag', 5)],
      '/coffees': [{ id: 'cof_open', finishedAt: null, freezer: [] }],
    };
    delete answers['/shots/meta/stats'];
    errors = { '/shots/meta/stats': 'Request failed (500)' };
    renderPage();
    expect(screen.getByText("Couldn't load your totals: Request failed (500)")).toBeTruthy();
    expect(screen.queryByText(/Couldn't load your shots/)).toBeNull();
  });

  it('names both the coffees and the totals when both fail', () => {
    answers = { '/shots?limit=200': [pull('s_open', 'cof_open', 'Open Bag', 5)] };
    errors = { '/coffees': 'Coffees down', '/shots/meta/stats': 'Totals down' };
    renderPage();
    expect(screen.getByText(/Couldn't load your coffees, .*: Coffees down$/)).toBeTruthy();
    expect(screen.getByText("Couldn't load your totals: Totals down")).toBeTruthy();
  });

  it('coaches the latest shot of a bag still open, not one just finished', () => {
    answers = {
      ...loaded,
      '/shots/meta/stats': stats,
      '/shots?limit=200': [
        pull('s_done', 'cof_done', 'Done Bag', 1),
        pull('s_open', 'cof_open', 'Open Bag', 5),
      ],
      '/coffees': [
        { id: 'cof_done', finishedAt: new Date().toISOString(), freezer: [] },
        { id: 'cof_open', finishedAt: null, freezer: [] },
      ],
    };
    renderPage();
    expect(screen.getByText(/^Last pull .*: Done Bag\.$/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Dialing in Open Bag' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Log the next shot/ })).toBeTruthy();
  });

  // The readings as a screen reader hears them: label, then value.
  const readings = (coach: HTMLElement) =>
    [...coach.querySelectorAll('.coach-readings > div')].map((d) => ({
      change: d.classList.contains('is-change'),
      label: d.querySelector('dt')?.textContent,
      value: d.querySelector('dd')?.textContent?.replace(/\s*→\s*/, ' → '),
    }));

  it('leads with the yield going from the last shot to the target', () => {
    answers = {
      ...loaded,
      '/shots/meta/stats': stats,
      '/shots?limit=200': [
        {
          ...pull('s_bitter', 'cof_open', 'Sweet Brazil', 1),
          doseG: 18.2,
          yieldG: 27.5,
          tasteBalance: 1,
        },
      ],
      '/coffees': [{ id: 'cof_open', finishedAt: null, freezer: [] }],
    };
    renderPage();
    const coach = screen.getByRole('region', { name: 'What to change next' });
    expect(within(coach).getByRole('heading', { name: 'Stop it a little sooner' })).toBeTruthy();
    // The coffee is a secondary link beside the next-shot action, not a line by the headline.
    const coffee = within(coach).getByRole('link', { name: 'Sweet Brazil' });
    expect(coffee.getAttribute('href')).toBe('/coffees/cof_open');
    expect(coffee.closest('.coach-actions')).toBeTruthy();
    expect(readings(coach)[1]).toEqual({ change: true, label: 'Yield', value: '27.5 → to 25.5 g' });
    // The cup carries the recorded taste, named for every reader.
    expect(within(coach).getByRole('button', { name: 'Leaning bitter' })).toBeTruthy();
    expect(readings(coach).filter((r) => r.change)).toHaveLength(1);
  });

  it('marks the grind change in steps from the last setting, without inventing a new one', () => {
    answers = {
      ...loaded,
      '/shots/meta/stats': stats,
      '/shots?limit=200': [
        { ...pull('s_fast', 'cof_open', 'Open Bag', 1), shotTimeS: 16, tasteBalance: -2 },
      ],
      '/coffees': [{ id: 'cof_open', finishedAt: null, freezer: [] }],
    };
    renderPage();
    const coach = screen.getByRole('region', { name: 'What to change next' });
    expect(readings(coach)[2]).toEqual({
      change: true,
      label: 'Grind',
      value: '12 → then 2 steps finer',
    });
  });

  it('shows a hold as the plain recipe, nothing singled out', () => {
    answers = {
      ...loaded,
      '/shots/meta/stats': stats,
      '/shots?limit=200': [pull('s_hold', 'cof_open', 'Open Bag', 1)],
      '/coffees': [{ id: 'cof_open', finishedAt: null, freezer: [] }],
    };
    renderPage();
    const coach = screen.getByRole('region', { name: 'What to change next' });
    expect(within(coach).getByRole('heading', { name: 'Keep this grind' })).toBeTruthy();
    expect(readings(coach).map((r) => [r.change, r.label, r.value])).toEqual([
      [false, 'Dose', '18 g'],
      [false, 'Yield', '36 g'],
      [false, 'Grind', '12'],
      [false, 'Time', '28 s'],
    ]);
  });

  it('keeps the recipe rather than a grind the shot never recorded', () => {
    answers = {
      ...loaded,
      '/shots/meta/stats': stats,
      '/shots?limit=200': [{ ...pull('s_hold', 'cof_open', 'Open Bag', 1), grindSetting: null }],
      '/coffees': [{ id: 'cof_open', finishedAt: null, freezer: [] }],
    };
    renderPage();
    const coach = screen.getByRole('region', { name: 'What to change next' });
    expect(within(coach).getByRole('heading', { name: 'Keep this recipe' })).toBeTruthy();
  });

  it('says the bag is finished when every shot is of a finished bag', () => {
    answers = {
      ...loaded,
      '/shots/meta/stats': stats,
      '/shots?limit=200': [pull('s_done', 'cof_done', 'Done Bag', 1)],
      '/coffees': [{ id: 'cof_done', finishedAt: new Date().toISOString(), freezer: [] }],
    };
    renderPage();
    expect(screen.getByRole('heading', { name: 'That bag is finished' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Log the next shot/ })).toBeNull();
  });

  it('coaches past a bag in the freezer, and says so when it was the last one pulled', () => {
    const frozen = {
      id: 'cof_cold',
      finishedAt: null,
      freezer: [{ id: 'frz_1', frozenOn: '2026-12-01', thawedOn: null }],
    };
    answers = {
      ...loaded,
      '/shots/meta/stats': stats,
      '/shots?limit=200': [
        pull('s_cold', 'cof_cold', 'Cold Bag', 1),
        pull('s_open', 'cof_open', 'Open Bag', 5),
      ],
      '/coffees': [frozen, { id: 'cof_open', finishedAt: null, freezer: [] }],
    };
    const { unmount } = renderPage();
    expect(screen.getByRole('heading', { name: 'Dialing in Open Bag' })).toBeTruthy();
    unmount();

    answers = {
      ...answers,
      '/shots?limit=200': [pull('s_cold', 'cof_cold', 'Cold Bag', 1)],
      '/coffees': [frozen],
    };
    renderPage();
    expect(screen.getByRole('heading', { name: 'That bag is in the freezer' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Log the next shot/ })).toBeNull();
  });
});

describe('Dashboard recent shots', () => {
  const shot = (id: string, brewedAt: Date) => ({
    id,
    coffeeId: null,
    coffeeName: `Coffee ${id}`,
    brewedAt: brewedAt.toISOString(),
    doseG: 18,
    yieldG: 36,
    shotTimeS: 28,
    grindSetting: 12,
    rating: 4,
    tasteBalance: 0,
    flavourNotes: [],
  });

  it('sits its heading outside the table and groups the rows under Today and Yesterday', () => {
    const today = new Date();
    today.setHours(0, 5, 0, 0);
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    answers = {
      ...loaded,
      '/shots/meta/stats': { ...loaded['/shots/meta/stats'], total: 3 },
      '/shots?limit=200': [shot('a', today), shot('b', yesterday), shot('c', yesterday)],
    };
    renderPage();
    const table = document.querySelector('.recent-table') as HTMLElement;
    expect(within(table).queryByRole('heading', { name: 'Recent shots' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Recent shots' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /All shots/ })).toHaveAttribute('href', '/shots');
    const groups = [...table.querySelectorAll('tbody')].map((g) => [
      g.querySelector('.logbook-day')?.textContent,
      g.querySelectorAll('tr:not(.logbook-day)').length,
    ]);
    expect(groups).toEqual([
      ['Today', 1],
      ['Yesterday', 2],
    ]);
  });

  it('opens the shot from its row or its coffee name', () => {
    answers = {
      ...loaded,
      '/shots/meta/stats': { ...loaded['/shots/meta/stats'], total: 1 },
      '/shots?limit=200': [shot('a', new Date())],
    };
    render(
      <MemoryRouter>
        <ThemeProvider>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/shots/:id" element={<p>Shot page</p>} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Coffee a' })).toHaveAttribute('href', '/shots/a');
    fireEvent.click(document.querySelector('.recent-table tr.clickable') as HTMLElement);
    expect(screen.getByText('Shot page')).toBeTruthy();
  });

  it('shows the time each shot was pulled, not a relative date', () => {
    const brewed = new Date();
    brewed.setHours(7, 42, 0, 0);
    answers = {
      ...loaded,
      '/shots/meta/stats': { ...loaded['/shots/meta/stats'], total: 1 },
      '/shots?limit=200': [shot('a', brewed)],
    };
    renderPage();
    const table = document.querySelector('.recent-table') as HTMLElement;
    const time = table.querySelector('time') as HTMLElement;
    expect(time.textContent).toBe(
      brewed.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
    );
    expect(time).toHaveAttribute('datetime', brewed.toISOString());
    expect(within(table).queryByText(/Today, /)).toBeNull();
  });
});

describe('Dashboard dial-in empty state', () => {
  const pull = (id: string) => ({
    id,
    coffeeId: 'cof_open',
    coffeeName: 'Open Bag',
    brewedAt: new Date().toISOString(),
    doseG: 18,
    yieldG: 36,
    shotTimeS: 28,
    grindSetting: 12,
    rating: 4,
    tasteBalance: 0,
    flavourNotes: [],
  });
  const dialIn = () => within(screen.getByRole('region', { name: 'Dial-in progress' }));

  it('asks for the first shot when there are none', () => {
    answers = { ...loaded };
    renderPage();
    expect(dialIn().getByRole('heading', { name: 'Start dialing in' })).toBeTruthy();
    expect(dialIn().getByText('Log your first shot to start tracking this coffee.')).toBeTruthy();
  });

  it('asks for another shot after the first one of the coffee', () => {
    answers = {
      ...loaded,
      '/shots/meta/stats': { ...loaded['/shots/meta/stats'], total: 1 },
      '/shots?limit=200': [pull('s_1')],
      '/coffees': [{ id: 'cof_open', finishedAt: null, freezer: [] }],
    };
    renderPage();
    expect(dialIn().getByRole('heading', { name: 'One shot down' })).toBeTruthy();
    expect(
      dialIn().getByText(
        'Log another shot to see how your adjustments affect taste and extraction time.',
      ),
    ).toBeTruthy();
  });
});
