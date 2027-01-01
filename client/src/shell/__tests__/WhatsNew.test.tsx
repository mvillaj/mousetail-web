import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode, type ReactNode } from 'react';
import { Link, MemoryRouter, useLocation } from 'react-router-dom';
import { Sprout } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Announcement } from '../../lib/announcements';
import { ToastProvider } from '../../components/Toast';
import { AuthProvider } from '../../lib/auth';
import { ThemeProvider } from '../../lib/theme';
import { holdUnsaved } from '../../lib/unsaved';
import Shell from '../Shell';

const NEWS: Announcement = {
  id: '2026-12-27-bag-photo',
  publishedOn: '2026-12-27',
  toast: {
    title: 'Something new is brewing.',
    description: 'You can now scan a bag.',
    short: 'Bag scanning.',
  },
  featured: {
    title: 'Scan a bag',
    description: 'It fills in the label.',
    action: { label: 'Add a coffee', to: '/coffees/new' },
  },
  improvements: [{ icon: Sprout, title: 'Edit a grinder', description: 'Correct its scale.' }],
};
vi.mock('../../lib/announcements', async (original) => ({
  ...(await original<typeof import('../../lib/announcements')>()),
  get ANNOUNCEMENTS() {
    return [NEWS];
  },
}));

const RETURNING = {
  displayName: 'Ada',
  onboardedAt: '2026-10-01T00:00:00.000Z',
  lastSeenAnnouncement: null as string | null,
  lastPresentedAnnouncement: null as string | null,
};
let initialUser: typeof RETURNING | null = RETURNING;
vi.mock('../../lib/auth', async () => {
  const { createContext, useContext, useState } = await import('react');
  const Ctx = createContext({});
  return {
    useAuth: () => useContext(Ctx),
    AuthProvider: ({ children }: { children: ReactNode }) => {
      const [user, setUser] = useState(initialUser);
      return (
        <Ctx.Provider value={{ user, setUser, logout: vi.fn() }}>
          {user ? null : <button onClick={() => setUser(RETURNING)}>Finish signing in</button>}
          {children}
        </Ctx.Provider>
      );
    },
  };
});
vi.mock('../../lib/machines', () => ({
  useMachines: () => ({ machines: [], capabilities: { profiling: 'none', cloud: null } }),
}));

function App() {
  const { pathname } = useLocation();
  return (
    <AuthProvider>
      <Shell>
        <output data-testid="where">{pathname}</output>
        <Link to="/">To dashboard</Link>
      </Shell>
    </AuthProvider>
  );
}

const renderAt = (path: string) =>
  render(
    <StrictMode>
      <MemoryRouter initialEntries={[path]}>
        <ThemeProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </ThemeProvider>
      </MemoryRouter>
    </StrictMode>,
  );

const dialog = () => screen.queryByRole('dialog', { name: 'What’s new in Mousetail' });
const sidebar = () => within(screen.getByRole('complementary'));
const entry = () => sidebar().getByRole('button', { name: /What’s new$/ });
const toast = () =>
  within(screen.getByRole('region', { name: 'Notifications' })).queryByRole('listitem');
const seeWhatsNew = () => screen.getByRole('button', { name: 'See what’s new' });
const posted = (what: 'seen' | 'presented') =>
  vi
    .mocked(fetch)
    .mock.calls.filter(([url]) => url === `/api/auth/me/announcement-${what}`)
    .map(([, init]) => JSON.parse(String(init?.body)) as unknown);
const UNREAD = /^Unread:\s*What’s new$/;

function stubStandalone() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(display-mode: standalone)',
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

beforeEach(() => {
  initialUser = RETURNING;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 204 })),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('the toast', () => {
  it('tells a returning brewer on the dashboard, and opens nothing by itself', async () => {
    renderAt('/');
    expect(toast()).toHaveTextContent('Something new is brewing.');
    expect(toast()).toHaveTextContent('You can now scan a bag.');
    expect(dialog()).toBeNull();
    // Told is not read: it is saved apart, and the dot stays.
    await waitFor(() => expect(posted('presented')).toContainEqual({ id: NEWS.id }));
    expect(posted('seen')).toHaveLength(0);
    expect(entry()).toHaveAccessibleName(UNREAD);
  });

  // The shell is on screen before the account is known.
  it('waits for the account, then tells them', () => {
    initialUser = null;
    renderAt('/');
    expect(toast()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Finish signing in' }));
    expect(toast()).toHaveTextContent('Something new is brewing.');
  });

  it('stays away once they were told, have read it, or joined since', () => {
    for (const change of [
      { lastPresentedAnnouncement: NEWS.id },
      { lastSeenAnnouncement: NEWS.id },
      { onboardedAt: '2026-12-28T00:00:00.000Z' },
    ]) {
      initialUser = { ...RETURNING, ...change };
      const { unmount } = renderAt('/');
      expect(toast()).toBeNull();
      unmount();
    }
    expect(posted('presented')).toHaveLength(0);
  });

  it('waits on any other page, then shows on reaching the dashboard', async () => {
    renderAt('/coffees/new');
    expect(toast()).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'To dashboard' }));
    await waitFor(() => expect(toast()).toBeInTheDocument());
  });

  it('waits when they come straight from logging a shot', async () => {
    renderAt('/log');
    fireEvent.click(screen.getByRole('link', { name: 'To dashboard' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/));
    expect(toast()).toBeNull();
    expect(posted('presented')).toHaveLength(0);
  });

  it('waits while something is unsaved', () => {
    const release = holdUnsaved();
    renderAt('/');
    expect(toast()).toBeNull();
    release();
  });

  it.each([
    ['dismissed', () => fireEvent.click(screen.getByRole('button', { name: /^Dismiss/ }))],
    [
      'left to run out',
      () =>
        fireEvent(
          screen.getByTestId('toast-progress'),
          new Event('webkitAnimationEnd', { bubbles: true }),
        ),
    ],
  ])('%s, it leaves the announcement unread and does not come back', async (_, end) => {
    renderAt('/');
    end();
    await waitFor(() => expect(toast()).toBeNull());
    expect(entry()).toHaveAccessibleName(UNREAD);
    fireEvent.click(sidebar().getByRole('link', { name: 'Changelog' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/changelog'));
    fireEvent.click(screen.getByRole('link', { name: 'To dashboard' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/));
    expect(toast()).toBeNull();
    expect(posted('seen')).toHaveLength(0);
  });

  it('does not follow them off the dashboard', async () => {
    renderAt('/');
    fireEvent.click(sidebar().getByRole('link', { name: 'Changelog' }));
    await waitFor(() => expect(toast()).toBeNull());
    expect(entry()).toHaveAccessibleName(UNREAD);
  });
});

describe('reading it', () => {
  it('from the toast opens the dialog, puts the toast away and clears the dot', async () => {
    renderAt('/');
    fireEvent.click(seeWhatsNew());
    const news = within(dialog()!);
    expect(news.getByText(/27/).closest('time')).toHaveAttribute('datetime', '2026-12-27');
    expect(news.getByRole('heading', { name: 'Scan a bag' })).toBeInTheDocument();
    expect(news.getByRole('heading', { name: 'Edit a grinder' })).toBeInTheDocument();
    expect(entry()).toHaveAccessibleName('What’s new');
    await waitFor(() => expect(posted('seen')).toEqual([{ id: NEWS.id }]));
    await waitFor(() => expect(toast()).toBeNull());
  });

  it('from the navigation puts the toast away too', async () => {
    renderAt('/');
    fireEvent.click(entry());
    expect(dialog()).toBeInTheDocument();
    await waitFor(() => expect(toast()).toBeNull());
    expect(entry()).toHaveAccessibleName('What’s new');
  });

  it.each([
    ['Done', () => fireEvent.click(screen.getByRole('button', { name: 'Done' }))],
    ['the close button', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
    ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
    ['the backdrop', () => fireEvent.mouseDown(document.querySelector('.overlay-scroll')!)],
  ])('ends with %s', async (_, close) => {
    renderAt('/');
    fireEvent.click(entry());
    close();
    await waitFor(() => expect(dialog()).toBeNull());
  });

  it('counts for this visit when saving fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    renderAt('/');
    fireEvent.click(seeWhatsNew());
    await waitFor(() => expect(posted('seen')).toHaveLength(1));
    expect(entry()).toHaveAccessibleName('What’s new');
  });

  it.each([
    ['Add a coffee', '/coffees/new'],
    ['View changelog', '/changelog'],
  ])('and following %s goes there and closes it', async (name, to) => {
    renderAt('/');
    fireEvent.click(entry());
    fireEvent.click(within(dialog()!).getByRole('link', { name }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(to));
    await waitFor(() => expect(dialog()).toBeNull());
  });
});

describe('finding it again', () => {
  beforeEach(() => {
    initialUser = { ...RETURNING, lastSeenAnnouncement: NEWS.id };
  });

  it('reopens from the sidebar on any page, without saving it again', async () => {
    renderAt('/coffees/new');
    fireEvent.click(entry());
    expect(dialog()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(posted('seen')).toHaveLength(0);
  });

  it('opens from the phone menu, which closes', async () => {
    renderAt('/coffees/new');
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    const menu = await screen.findByRole('menu', { name: 'Menu' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'About' }));
    const about = await screen.findByRole('menu', { name: 'About' });
    fireEvent.click(within(about).getByRole('menuitem', { name: 'What’s new' }));
    await waitFor(() => expect(dialog()).toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Menu' })).toBeNull());
  });

  it('opens from the installed app’s More sheet, and gives focus back to More', async () => {
    stubStandalone();
    renderAt('/coffees/new');
    const more = screen.getByRole('button', { name: 'More' });
    fireEvent.click(more);
    const sheet = screen.getByRole('dialog', { name: 'More' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'What’s new' }));
    expect(dialog()).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'More' })).toBeNull());
    fireEvent.click(within(dialog()!).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(more).toHaveFocus();
  });
});

describe('the unread dot where the entry is hidden', () => {
  it('shows on the phone menu’s button and its About row', async () => {
    renderAt('/coffees/new');
    fireEvent.click(screen.getByRole('button', { name: 'Menu, unread' }));
    const menu = await screen.findByRole('menu', { name: 'Menu' });
    expect(within(menu).getByRole('menuitem', { name: /^Unread:\s*About$/ })).toBeInTheDocument();
  });

  it('shows on the installed app’s More tab', () => {
    stubStandalone();
    renderAt('/coffees/new');
    expect(screen.getByRole('button', { name: /^Unread:\s*More$/ })).toBeInTheDocument();
  });
});
