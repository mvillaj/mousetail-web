import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../lib/theme';
import Dashboard, { DASHBOARD_DELAY_MS, GATHER_MS } from '../Dashboard';

const ADA = { id: 'usr_1', displayName: 'Ada Lovelace' };
let user: typeof ADA | null = ADA;
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ user }) }));

// What each endpoint has answered so far. Null data with no error is still loading.
let answers: Record<string, unknown> = {};
let errors: Record<string, string> = {};
// What a change to the log voided, offered until the new answer lands.
let outdated: Record<string, unknown> = {};
vi.mock('../../lib/api', () => ({
  useApi: (path: string | null) => ({
    data: path != null && path in answers ? answers[path] : null,
    outdated: path != null && !(path in answers) ? (outdated[path] ?? null) : null,
    error: path == null ? null : (errors[path] ?? null),
    loading: path != null && !(path in answers) && !(path in errors),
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
  outdated = {};
  user = ADA;
});

afterEach(() => {
  vi.useRealTimers();
});

const LOADING = 'Loading your dashboard…';
const REVIEWING = 'Reviewing your last shot…';
const coachCard = () => screen.getByRole('region', { name: 'What to change next' });
// Still to come: its room is held, out of sight and out of the accessibility tree.
const held = (selector: string) => document.querySelector(selector)?.closest('.is-room') != null;
const loadingCup = () => document.querySelector('.dash-waiting');
const aShot = {
  id: 'shot_1',
  coffeeId: 'cof_1',
  coffeeName: 'Guji',
  brewedAt: new Date().toISOString(),
  doseG: 18,
  yieldG: 36,
  shotTimeS: 28,
  grindSetting: 12,
  rating: 4,
  tasteBalance: 0,
  flavourNotes: [],
};
const oneShot = {
  ...loaded,
  '/shots?limit=200': [aShot],
  '/shots/meta/stats': { ...loaded['/shots/meta/stats'], total: 1 },
  '/coffees': [{ id: 'cof_1', finishedAt: null, freezer: [] }],
};

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe('Dashboard first load', () => {
  it('draws no part of itself, greeting included, and says nothing of a quick wait', () => {
    renderPage();
    for (const part of ['.page-head', '.coach', '.dialin-card', '.dash-summary', '.recent-shots']) {
      expect(held(part), part).toBe(true);
    }
    wait(DASHBOARD_DELAY_MS - 1);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(loadingCup()).not.toHaveAttribute('data-shown');
  });

  it('shows and announces one loading indicator when the load runs long', () => {
    renderPage();
    wait(DASHBOARD_DELAY_MS);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(LOADING);
    expect(document.querySelectorAll('.waiting-cup')).toHaveLength(1);
    expect(loadingCup()).toHaveAttribute('data-shown');
  });

  it('brings every section in whole and at once, and lets the indicator fade out', () => {
    const { rerender } = renderPage();
    wait(DASHBOARD_DELAY_MS);
    answers = { ...oneShot };
    rerender(page());

    expect(document.querySelector('.is-room')).toBeNull();
    for (const part of ['.page-head', '.dash-top', '.dash-summary', '.recent-shots']) {
      expect(document.querySelector(part), part).toHaveAttribute('data-enter', 'reveal');
    }
    // What is on a card comes in with it, with no movement of its own and no pour.
    expect(document.querySelector('[data-enter] [data-enter], [data-change]')).toBeNull();
    expect(coachCard()).not.toHaveAttribute('data-pours');
    expect(screen.getByRole('heading', { level: 1, name: /, Ada$/ })).toBeTruthy();
    expect(screen.getByText(/^Last pull/)).toBeTruthy();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    const leaving = loadingCup() as HTMLElement;
    expect(leaving).not.toHaveAttribute('data-shown');
    fireEvent.transitionEnd(leaving);
    expect(document.querySelector('.waiting-cup')).toBeNull();
  });

  it('never brings in the indicator after a quick load', () => {
    const { rerender } = renderPage();
    answers = { ...oneShot };
    rerender(page());
    wait(DASHBOARD_DELAY_MS * 2);
    expect(document.querySelector('.waiting-cup')).toBeNull();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('greets by name from the first, once sign-in has finished', () => {
    user = null;
    answers = { ...oneShot };
    const { rerender } = renderPage();
    expect(screen.queryByRole('heading', { level: 1 })?.closest('.is-room')).toBeTruthy();

    user = ADA;
    rerender(page());
    expect(screen.getByRole('heading', { level: 1, name: /, Ada$/ })).toBeTruthy();
    expect(held('.page-head')).toBe(false);
  });

  it('gives answers that land close together the time to arrive as one, and no more', () => {
    answers = { ...oneShot };
    delete answers['/shots/meta/stats'];
    renderPage();
    wait(GATHER_MS - 1);
    expect(held('.recent-shots')).toBe(true);
    wait(1);
    expect(held('.recent-shots')).toBe(false);
    expect(held('.coach')).toBe(false);
    expect(document.querySelector('.dash-summary.is-room')).toHaveAttribute('aria-hidden', 'true');
  });

  it('does not bring in the totals ahead of the shots', () => {
    answers = { '/shots/meta/stats': oneShot['/shots/meta/stats'] };
    renderPage();
    wait(DASHBOARD_DELAY_MS * 2);
    expect(held('.dash-summary')).toBe(true);
  });

  it('lets go of the totals’ place once the shots say there is nothing to total', () => {
    answers = { ...loaded };
    delete answers['/shots/meta/stats'];
    renderPage();
    wait(GATHER_MS);
    expect(document.querySelector('.dash-summary')).toBeNull();
  });

  it('names a failure only once there is a page for it', () => {
    errors = { '/shots/meta/stats': 'Request failed (500)' };
    const { rerender } = renderPage();
    wait(DASHBOARD_DELAY_MS);
    expect(screen.queryByText(/^Couldn't load/)).toBeNull();
    answers = { ...oneShot };
    delete answers['/shots/meta/stats'];
    rerender(page());
    expect(screen.getByText(/^Couldn't load your totals/)).toBeTruthy();
  });

  it('is on screen, not loading, when the shots fail', () => {
    errors = { '/shots?limit=200': 'Request failed (500)' };
    answers = { ...loaded };
    delete answers['/shots?limit=200'];
    renderPage();
    expect(screen.getByText(/^Couldn't load your shots/)).toBeTruthy();
    expect(document.querySelector('.is-room')).toBeNull();
    expect(loadingCup()).toBeNull();
  });
});

describe('Dashboard with answers in hand', () => {
  it('draws them at once on coming back, with nothing entering', () => {
    answers = { ...oneShot };
    renderPage();
    expect(within(coachCard()).getByRole('heading', { name: 'Keep this grind' })).toBeTruthy();
    expect(document.querySelector('.waiting-cup')).toBeNull();
    expect(document.querySelector('[data-enter], [data-change], [data-pours]')).toBeNull();
  });

  it('welcomes someone with no shots yet', () => {
    answers = { ...loaded };
    renderPage();
    expect(screen.getByRole('heading', { name: 'Pull your first shot' })).toBeTruthy();
    expect(document.querySelector('.is-room')).toBeNull();
  });
});

describe('Dashboard after a change to the log', () => {
  const changed = { ...aShot, id: 'shot_2', shotTimeS: 16, tasteBalance: -2 };

  it('keeps its cards and layout, but not the old advice, while the coach looks at the change', () => {
    outdated = { ...oneShot };
    const { rerender } = renderPage();
    const coach = coachCard();
    const table = screen.getByRole('table');
    expect(document.querySelector('.dash-summary')).toHaveTextContent('1shot logged');
    expect(screen.getByRole('heading', { name: 'Dialing in Guji' })).toBeTruthy();
    expect(coach).toHaveAttribute('aria-busy', 'true');
    expect(coach.querySelector('h2')?.closest('.is-room')).toBeTruthy();
    expect(within(coach).queryByRole('link')).toBeNull();
    // The wait is the coach's alone, and its cup is there from the start.
    expect(loadingCup()).toBeNull();
    expect(document.querySelector('.coach-waiting')).toHaveAttribute('data-shown');
    wait(DASHBOARD_DELAY_MS);
    expect(screen.getByRole('status')).toHaveTextContent(REVIEWING);

    answers = {
      ...oneShot,
      '/shots?limit=200': [changed, aShot],
      '/shots/meta/stats': { ...oneShot['/shots/meta/stats'], total: 2 },
    };
    rerender(page());
    expect(coachCard()).toBe(coach);
    expect(screen.getByRole('table')).toBe(table);
    expect(within(coach).getByRole('heading', { name: /finer$/ })).toBeTruthy();
    expect(coach).toHaveAttribute('data-change', 'reveal');
    expect(coach).toHaveAttribute('data-pours');
    expect(document.querySelector('.dash-top')).not.toHaveAttribute('data-enter');
    const totals = document.querySelector('.dash-summary');
    expect(totals).toHaveTextContent('2shots logged');
    expect(totals).toHaveAttribute('data-enter', 'update');
  });

  it('pours no new cup when the assessment comes back the same', () => {
    outdated = { ...oneShot };
    const { rerender } = renderPage();
    answers = { ...oneShot };
    rerender(page());
    expect(within(coachCard()).getByRole('heading', { name: 'Keep this grind' })).toBeTruthy();
    expect(coachCard()).not.toHaveAttribute('data-pours');
  });

  it('pours when a refresh changes the assessment on screen', () => {
    answers = { ...oneShot };
    const { rerender } = renderPage();
    answers = { ...oneShot, '/shots?limit=200': [changed, aShot] };
    rerender(page());
    expect(coachCard()).toHaveAttribute('data-pours');
    expect(coachCard()).toHaveAttribute('data-change', 'update');
  });

  it('does not coach on new shots with outdated bags', () => {
    outdated = { ...oneShot };
    answers = { ...oneShot };
    delete answers['/coffees'];
    renderPage();
    act(() => vi.advanceTimersByTime(DASHBOARD_DELAY_MS));
    expect(coachCard()).toHaveAttribute('aria-busy', 'true');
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
    act(() => vi.advanceTimersByTime(DASHBOARD_DELAY_MS));
    expect(screen.getByRole('status')).toHaveTextContent(LOADING);
    expect(held('.coach')).toBe(true);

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
