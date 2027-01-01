import {
  act,
  fireEvent,
  render as renderBare,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { Link, MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { LazyMotion, domMax } from 'motion/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import MoreSheet from '../shell/MoreSheet';
import { navFor } from '../shell/navLinks';
import { LOADING_DELAY_MS } from '../hooks/useDelayPassed';
import { forgetCapabilities, rememberCapabilities } from '../lib/lastCapabilities';
import { ThemeProvider } from '../lib/theme';
import { ToastProvider } from '../components/Toast';

// As main.tsx does: the shell shows toasts.
const render = (ui: ReactNode) => renderBare(ui, { wrapper: ToastProvider });

// As the installed app reports itself; jsdom has no matchMedia, so a plain tab otherwise.
function stubStandalone() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(display-mode: standalone)',
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

let authUser: { displayName: string; onboardedAt: string | null } = {
  displayName: 'Tester',
  onboardedAt: '2026-10-01T00:00:00.000Z',
};

let authReady = true;
let signedIn = true;

vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    user: authReady && signedIn ? authUser : null,
    ready: authReady,
    signedIn,
    accountId: signedIn ? 'ada' : null,
    logout: vi.fn(),
  }),
}));

vi.mock('../lib/machines', () => ({
  useMachines: () => ({
    machines: [],
    capabilities: { profiling: 'none', cloud: null },
    ready: true,
  }),
}));

// Nothing to announce: that has its own tests, in shell/__tests__/WhatsNew.test.tsx.
vi.mock('../lib/announcements', async (original) => ({
  ...(await original<typeof import('../lib/announcements')>()),
  ANNOUNCEMENTS: [],
}));

// The routing is under test here, not the pages.
vi.mock('../pages/Dashboard', () => ({ default: () => <h1>Dashboard page</h1> }));
vi.mock('../pages/GettingStarted', () => ({ default: () => <h1>Getting started page</h1> }));
vi.mock('../pages/Explore', () => ({ default: () => <h1>Explore page</h1> }));
vi.mock('../pages/ProfilePage', () => ({ default: () => <h1>Profile page</h1> }));
vi.mock('../pages/Landing', () => ({ default: () => <h1>Landing page</h1> }));
// A page whose code is slow to arrive: it waits for `machinesPage.arrive()`.
const machinesPage = vi.hoisted(() => {
  let arrive = () => {};
  const arrived = new Promise<void>((done) => (arrive = done));
  return { arrive, arrived };
});
vi.mock('../pages/Machines', async () => {
  await machinesPage.arrived;
  return { default: () => <h1>Machines page</h1> };
});
// A page with state of its own, to see whether a navigation remounts it.
vi.mock('../pages/CoffeeDetail', async () => {
  const { useState } = await import('react');
  const { useNavigate } = await import('react-router-dom');
  return {
    default: function CoffeeDetail() {
      const navigate = useNavigate();
      const [note, setNote] = useState('');
      return (
        <>
          <h1>Coffee page</h1>
          <p>{note || 'No note'}</p>
          <button
            onClick={() => {
              navigate('/coffees/saved', { replace: true });
              setNote('Saved.');
            }}
          >
            Save
          </button>
        </>
      );
    },
  };
});

function renderSheet() {
  const onClose = vi.fn();
  const groups = navFor({ profiling: 'pressure', cloud: 'fellow' });
  const { container, unmount } = render(
    <MemoryRouter>
      <ThemeProvider>
        <MoreSheet groups={groups} onClose={onClose} />
      </ThemeProvider>
    </MemoryRouter>,
  );
  const overlay = container.querySelector('.sheet-overlay') as HTMLElement;
  return { onClose, overlay, unmount };
}

describe('MoreSheet', () => {
  // iOS Safari never sends mousedown for a tap on the backdrop, only click.
  it('closes when the backdrop is clicked', async () => {
    const { onClose, overlay } = renderSheet();
    fireEvent.click(overlay);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('stays open when the sheet itself is clicked', () => {
    const { onClose } = renderSheet();
    fireEvent.click(screen.getByRole('dialog', { name: 'More' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on Escape', async () => {
    const { onClose } = renderSheet();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('closes from its Close button', async () => {
    const { onClose } = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('plays out before closing, and leaves at the tap on a link', async () => {
    const { onClose, overlay } = renderSheet();
    fireEvent.click(screen.getByRole('link', { name: 'Grinders' }));
    expect(overlay).toHaveAttribute('data-closing');
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('uses the short Fellow label so its tile stays on one line', () => {
    renderSheet();
    expect(screen.getByRole('link', { name: 'Fellow' })).toHaveAttribute('href', '/fellow');
    expect(screen.queryByRole('link', { name: 'Fellow integration' })).not.toBeInTheDocument();
  });

  it('uses the short About label so its tile stays on one line', () => {
    renderSheet();
    expect(screen.getByRole('link', { name: 'About' })).toHaveAttribute('href', '/about');
  });

  it('holds the page still while open and releases it on close', () => {
    const { unmount } = renderSheet();
    expect(document.documentElement.style.overflow).toBe('hidden');
    unmount();
    expect(document.documentElement.style.overflow).toBe('');
  });
});

describe('navFor', () => {
  const links = (caps: Parameters<typeof navFor>[0]) =>
    navFor(caps).flatMap((g) => g.links.map((l) => l.to));

  it('always offers My account, with or without a Fellow machine', () => {
    expect(links({ profiling: 'none', cloud: null })).toContain('/account');
    expect(links({ profiling: 'pressure', cloud: 'fellow' })).toContain('/account');
  });

  it('lists My account first in Settings, above the Fellow one', () => {
    const account = navFor({ profiling: 'pressure', cloud: 'fellow' }).find(
      (g) => g.section === 'Settings',
    );
    expect(account?.links.map((l) => l.to)).toEqual(['/account', '/fellow']);
  });

  it('lists About first in the About section', () => {
    const about = navFor({ profiling: 'none', cloud: null }).find((g) => g.section === 'About');
    expect(about?.links.map((l) => l.to)).toEqual(['/about', '/getting-started', '/changelog']);
  });
});

describe('first-run redirect', () => {
  function Where() {
    return <output data-testid="where">{useLocation().pathname}</output>;
  }

  const renderAt = (path: string) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <ThemeProvider>
          <App />
          <Where />
        </ThemeProvider>
      </MemoryRouter>,
    );

  it('sends a user who has not finished getting started there first', async () => {
    authUser = { displayName: 'New', onboardedAt: null };
    renderAt('/shots');
    expect(await screen.findByRole('heading', { name: 'Getting started page' })).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/getting-started');
  });

  it('leaves an onboarded user where they asked to go', () => {
    authUser = { displayName: 'Old', onboardedAt: '2026-10-01T00:00:00.000Z' };
    renderAt('/');
    expect(screen.getByTestId('where').textContent).toBe('/');
    expect(screen.getByRole('heading', { name: 'Dashboard page' })).toBeTruthy();
  });

  it('keeps getting started reachable from the nav afterwards', () => {
    const links = navFor({ profiling: 'none', cloud: null }).flatMap((g) =>
      g.links.map((l) => l.to),
    );
    expect(links).toContain('/getting-started');
  });
});

describe('legal pages', () => {
  afterEach(() => {
    authReady = true;
    signedIn = true;
    authUser = { displayName: 'Tester', onboardedAt: '2026-10-01T00:00:00.000Z' };
  });

  const renderAt = (path: string) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <ThemeProvider>
          <App />
        </ThemeProvider>
      </MemoryRouter>,
    );

  it('shows the privacy policy before anyone is known to be signed in', async () => {
    authReady = false;
    signedIn = false;
    renderAt('/privacy');
    expect(await screen.findByRole('heading', { level: 1, name: 'Privacy policy' })).toBeTruthy();
    // /account would bounce a signed-out reader to the landing page.
    for (const link of screen.getAllByRole('link', { name: 'My account' })) {
      expect(link).toHaveAttribute('href', '/sign-in');
    }
  });

  it('shows the terms to a user who has not finished getting started', async () => {
    authUser = { displayName: 'New', onboardedAt: null };
    renderAt('/terms');
    expect(await screen.findByRole('heading', { level: 1, name: 'Terms of service' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Getting started page' })).toBeNull();
  });

  it('names the contact address and links each page to the other', async () => {
    renderAt('/privacy');
    expect(
      (await screen.findAllByRole('link', { name: 'hello@mousetail.app' }))[0],
    ).toHaveAttribute('href', 'mailto:hello@mousetail.app');
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
  });

  it('opens the other page at the top, since the shell is not there to reset it', async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    renderAt('/privacy');
    const terms = await screen.findByRole('link', { name: 'Terms' });
    scrollTo.mockClear();
    fireEvent.click(terms);
    expect(await screen.findByRole('heading', { level: 1, name: 'Terms of service' })).toBeTruthy();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
    vi.unstubAllGlobals();
  });
});

describe('signed out', () => {
  afterEach(() => {
    signedIn = true;
  });

  // Auth is ready and no one is signed in.
  const renderSignedOut = (path: string) => {
    signedIn = false;
    return render(
      <MemoryRouter initialEntries={[path]}>
        <ThemeProvider>
          <App />
        </ThemeProvider>
      </MemoryRouter>,
    );
  };

  it('opens Explore in the public frame, with the landing page bar', async () => {
    renderSignedOut('/explore');
    expect(await screen.findByRole('heading', { name: 'Explore page' })).toBeTruthy();
    const site = screen.getByRole('navigation', { name: 'Site' });
    expect(within(site).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
    expect(within(site).getByRole('link', { name: /^Explore/ })).toHaveAttribute(
      'href',
      '/explore',
    );
    expect(screen.queryByRole('navigation', { name: /main/i })).toBeNull();
  });

  it("opens a shared profile's page in the public frame", async () => {
    renderSignedOut('/explore/profiles/prf_1');
    expect(await screen.findByRole('heading', { name: 'Profile page' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
  });

  it("keeps a coffee's own page for members", async () => {
    renderSignedOut('/coffees/cof_1');
    expect(await screen.findByRole('heading', { name: 'Landing page' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Coffee page' })).toBeNull();
  });
});

describe('page transitions', () => {
  function Back() {
    const navigate = useNavigate();
    return <button onClick={() => navigate(-1)}>Back</button>;
  }

  const renderApp = () =>
    render(
      <MemoryRouter initialEntries={['/']}>
        <ThemeProvider>
          <App />
          <Link to="/getting-started">Go</Link>
          <Back />
        </ThemeProvider>
      </MemoryRouter>,
    );

  const pages = () => document.querySelectorAll('.page');

  it('drops the old page as the new one arrives, and fades only the new one', async () => {
    authUser = { displayName: 'Old', onboardedAt: '2026-10-01T00:00:00.000Z' };
    render(
      <LazyMotion features={domMax}>
        <MemoryRouter initialEntries={['/']}>
          <ThemeProvider>
            <App />
            <Link to="/getting-started">Go</Link>
          </ThemeProvider>
        </MemoryRouter>
      </LazyMotion>,
    );
    expect(screen.getByRole('heading', { name: 'Dashboard page' })).toBeTruthy();
    // Launch has nothing to fade from.
    expect(pages()[0]).not.toHaveAttribute('data-arriving');

    fireEvent.click(screen.getByRole('link', { name: 'Go' }));
    await screen.findByRole('heading', { name: 'Getting started page' });
    // Gone in the same commit: the two are never on screen together.
    expect(screen.queryByText('Dashboard page')).toBeNull();
    expect(pages()).toHaveLength(1);
    expect(pages()[0]).toHaveAttribute('data-arriving');
  });

  it('swaps with no fade on back', async () => {
    authUser = { displayName: 'Old', onboardedAt: '2026-10-01T00:00:00.000Z' };
    renderApp();
    fireEvent.click(screen.getByRole('link', { name: 'Go' }));
    await screen.findByRole('heading', { name: 'Getting started page' });

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByRole('heading', { name: 'Dashboard page' });
    expect(screen.queryByText('Getting started page')).toBeNull();
    expect(pages()).toHaveLength(1);
    expect(pages()[0]).not.toHaveAttribute('data-arriving');
  });

  it('starts a new page at the top, and leaves back and forward to the browser', async () => {
    authUser = { displayName: 'Old', onboardedAt: '2026-10-01T00:00:00.000Z' };
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    renderApp();
    scrollTo.mockClear();

    fireEvent.click(screen.getByRole('link', { name: 'Go' }));
    await screen.findByRole('heading', { name: 'Getting started page' });
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));

    scrollTo.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByRole('heading', { name: 'Dashboard page' });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  // A replace from /profiles/new to /profiles/<id> is the same page and must not lose "Saved.".
  it('keeps the page through a replace, and swaps it on a push to another path', async () => {
    authUser = { displayName: 'Old', onboardedAt: '2026-10-01T00:00:00.000Z' };
    render(
      <MemoryRouter initialEntries={['/coffees/first']}>
        <ThemeProvider>
          <App />
          <Link to="/coffees/other">Other coffee</Link>
        </ThemeProvider>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeTruthy();

    fireEvent.click(screen.getByRole('link', { name: 'Other coffee' }));
    expect(await screen.findByText('No note')).toBeTruthy();
  });
});

describe('the tab bar', () => {
  // The installed app's: a browser tab has the top menu instead.
  beforeEach(stubStandalone);
  afterEach(() => vi.unstubAllGlobals());
  // A cold page import can take a second on CI, past waitFor's limit. These tests are about the bar, not the download.
  beforeAll(async () => {
    await Promise.all([
      import('../pages/Coffees'),
      import('../pages/LogShot'),
      import('../pages/Shots'),
    ]);
  });

  const renderAt = (path: string) => {
    authUser = { displayName: 'Ada', onboardedAt: '2026-10-01T00:00:00.000Z' };
    const { container } = render(
      <MemoryRouter initialEntries={[path]}>
        <ThemeProvider>
          <App />
        </ThemeProvider>
      </MemoryRouter>,
    );
    return container.querySelector('nav.tabbar') as HTMLElement;
  };
  const highlight = (bar: HTMLElement) => bar.querySelector('.tab-highlight') as HTMLElement;
  const tabIndex = (bar: HTMLElement) => highlight(bar).style.getPropertyValue('--tab-index');

  it('puts the highlight under the active destination, and moves it when another is tapped', async () => {
    const bar = renderAt('/');
    expect(tabIndex(bar)).toBe('0');
    expect(highlight(bar)).not.toHaveAttribute('data-hidden');

    fireEvent.click(within(bar).getByRole('link', { name: 'Coffees' }));
    // The navigation waits for the page's code, so the highlight moves when it lands.
    await waitFor(() => expect(tabIndex(bar)).toBe('2'));
  });

  it('keeps the highlight on a destination for the pages under it', () => {
    const bar = renderAt('/shots/12');
    expect(within(bar).getByRole('link', { name: 'Shots' })).toHaveClass('active');
    expect(tabIndex(bar)).toBe('1');
  });

  it('fades out where it was on a page with no tab, and comes back under the new tab without sliding', async () => {
    const bar = renderAt('/coffees');
    fireEvent.click(within(bar).getByRole('link', { name: 'Log shot' }));
    await waitFor(() => expect(highlight(bar)).toHaveAttribute('data-hidden', 'true'));
    expect(tabIndex(bar)).toBe('2');

    fireEvent.click(within(bar).getByRole('link', { name: 'Shots' }));
    await waitFor(() => expect(tabIndex(bar)).toBe('1'));
    expect(highlight(bar)).toHaveAttribute('data-jump', 'true');

    fireEvent.click(within(bar).getByRole('link', { name: 'Home' }));
    await waitFor(() => expect(highlight(bar)).not.toHaveAttribute('data-jump'));
  });

  it('hides the highlight on Log shot’s own page, and keeps its name for screen readers', () => {
    const bar = renderAt('/log');
    expect(within(bar).getByRole('link', { name: 'Log shot' })).toHaveClass('active');
    expect(highlight(bar)).toHaveAttribute('data-hidden', 'true');
  });
});

describe('the phone menu in a browser tab', () => {
  function Where() {
    return <output data-testid="where">{useLocation().pathname}</output>;
  }
  beforeAll(async () => {
    await import('../pages/Grinders');
  });
  const renderAt = (path: string) => {
    authUser = { displayName: 'Ada', onboardedAt: '2026-10-01T00:00:00.000Z' };
    return render(
      <MemoryRouter initialEntries={[path]}>
        <ThemeProvider>
          <App />
          <Where />
        </ThemeProvider>
      </MemoryRouter>,
    );
  };
  const topbar = (container: HTMLElement) =>
    container.querySelector('header.topbar') as HTMLElement;
  const openMenu = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    return screen.findByRole('menu', { name: 'Menu' });
  };

  it('has no tab bar, floating Log shot or More sheet', () => {
    const { container } = renderAt('/shots/12');
    expect(container.querySelector('.tabbar')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Log shot' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });

  it('puts Log a shot above everything else, and marks it on its own page', async () => {
    renderAt('/log');
    const [first] = within(await openMenu()).getAllByRole('menuitem');
    expect(first).toHaveAccessibleName('Log a shot');
    expect(first).toHaveAttribute('href', '/log');
    expect(first).toHaveAttribute('aria-current', 'page');
  });

  it('lists every destination, marks the current page, and goes where it is told', async () => {
    renderAt('/shots/12');
    const menu = await openMenu();
    for (const name of ['Dashboard', 'Shot log', 'Grinders', 'My coffees', 'Explore', 'About']) {
      expect(within(menu).getByRole('menuitem', { name })).toBeTruthy();
    }
    for (const section of ['Brewing', 'Equipment', 'Library', 'Settings']) {
      expect(within(menu).getByRole('group', { name: section })).toBeTruthy();
    }
    expect(
      within(within(menu).getByRole('group', { name: 'Settings' })).getByRole('menuitem', {
        name: 'Appearance',
      }),
    ).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Shot log' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(menu).getByRole('menuitem', { name: 'Dashboard' })).not.toHaveAttribute(
      'aria-current',
    );

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Grinders' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/grinders'));
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Menu' })).toBeNull());
  });

  it('keeps the About pages behind one row, and goes to them from there', async () => {
    renderAt('/');
    const menu = await openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Changelog' })).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'About' }));
    const about = await screen.findByRole('menu', { name: 'About' });
    expect(within(about).getByRole('menuitem', { name: 'About Mousetail' })).toBeTruthy();
    expect(within(about).getByRole('menuitem', { name: 'Getting started' })).toBeTruthy();

    fireEvent.click(within(about).getByRole('menuitem', { name: 'Changelog' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/changelog'));
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Menu' })).toBeNull());
  });

  it('stays up while a page is slow, can be dismissed by hand, and closes as the page arrives', async () => {
    renderAt('/');
    const trigger = () => screen.getByRole('button', { name: 'Menu', hidden: true });
    const tap = async () => {
      const link = within(await openMenu()).getByRole('menuitem', { name: 'Machines' });
      fireEvent.click(link);
      return link;
    };

    const link = await tap();
    expect(link).toHaveAttribute('data-going');
    // Waiting, but not marked as the page you are on.
    expect(link).not.toHaveAttribute('data-active');
    expect(link).not.toHaveAttribute('aria-current');
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Dashboard page')).toBeInTheDocument();

    fireEvent.keyDown(link, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Menu' })).toBeNull());
    expect(screen.getByText('Dashboard page')).toBeInTheDocument();

    await tap();
    machinesPage.arrive();
    await screen.findByText('Machines page');
    // In the same commit: the menu is never left over the new page, nor gone before it.
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Dashboard page')).toBeNull();
  });

  it('stays open when a link is opened in a new tab', async () => {
    renderAt('/');
    const link = within(await openMenu()).getByRole('menuitem', { name: 'Grinders' });
    // jsdom would try to follow it. From the window, so the app sees the click first, unprevented.
    window.addEventListener('click', (e) => e.preventDefault(), { once: true });
    fireEvent.click(link, { metaKey: true });
    expect(link).not.toHaveAttribute('data-going');
    expect(screen.getByRole('menu', { name: 'Menu' })).toBeInTheDocument();
  });

  it('closes when the window widens out of the phone layout', async () => {
    const listeners = new Set<() => void>();
    const layout = {
      matches: true,
      media: '(max-width: 860px)',
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    };
    vi.stubGlobal('matchMedia', (query: string) =>
      query === layout.media
        ? layout
        : {
            matches: false,
            media: query,
            addEventListener: () => {},
            removeEventListener: () => {},
          },
    );
    renderAt('/');
    await openMenu();
    layout.matches = false;
    act(() => listeners.forEach((fn) => fn()));
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Menu' })).toBeNull());
    vi.unstubAllGlobals();
  });

  it('sets the theme from Appearance', async () => {
    renderAt('/');
    const menu = await openMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Appearance' }));
    const appearance = await screen.findByRole('menu', { name: 'Appearance' });
    fireEvent.click(within(appearance).getByRole('menuitemradio', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(within(appearance).getByRole('menuitemradio', { name: 'Dark' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('takes the wordmark to the dashboard', async () => {
    const { container } = renderAt('/grinders');
    fireEvent.click(within(topbar(container)).getByRole('link', { name: 'mousetail' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/));
  });
});

describe('the installed app', () => {
  beforeEach(stubStandalone);
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the tab bar and leaves the top bar to the wordmark', () => {
    authUser = { displayName: 'Ada', onboardedAt: '2026-10-01T00:00:00.000Z' };
    const { container } = render(
      <MemoryRouter>
        <ThemeProvider>
          <App />
        </ThemeProvider>
      </MemoryRouter>,
    );
    expect(
      within(container.querySelector('nav.tabbar') as HTMLElement).getByRole('button', {
        name: 'More',
      }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
  });
});

describe('the sidebar', () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  // `left` is how it was last left on this device; null is a first visit.
  const renderShell = (left: 'open' | 'rail' | null = 'rail') => {
    authUser = { displayName: 'Ada', onboardedAt: '2026-10-01T00:00:00.000Z' };
    if (left) localStorage.setItem('brewlab.sidebar', left);
    return render(
      <MemoryRouter>
        <ThemeProvider>
          <App />
        </ThemeProvider>
      </MemoryRouter>,
    );
  };
  const aside = () => screen.getByRole('complementary');

  it('starts open on a first visit, with labels rather than tooltips', () => {
    const { container } = renderShell(null);
    expect(container.querySelector('.shell')).toHaveAttribute('data-sidebar', 'open');
    expect(within(aside()).getByRole('link', { name: 'Grinders' })).not.toHaveAttribute('title');
  });

  it('plays a link’s icon while the link is hovered, and only that one', () => {
    renderShell(null);
    const link = within(aside()).getByRole('link', { name: 'Grinders' });
    const playing = () => aside().querySelectorAll('.nav-icon[data-animating]');
    expect(playing()).toHaveLength(0);

    fireEvent.pointerEnter(link);
    expect(playing()).toHaveLength(1);
    expect(link.querySelector('.nav-icon')).toHaveAttribute('data-animating', 'true');

    fireEvent.pointerLeave(link);
    expect(playing()).toHaveLength(0);
  });

  it('plays a link’s icon when tabbed to, but not when focused by a click', () => {
    renderShell(null);
    const link = within(aside()).getByRole('link', { name: 'Grinders' });
    const icon = () => link.querySelector('.nav-icon');
    const focusVisible = vi.spyOn(link, 'matches');

    // A click focuses the link too; the move shouldn't replay on every one.
    focusVisible.mockReturnValue(false);
    fireEvent.focus(link);
    expect(icon()).not.toHaveAttribute('data-animating');
    fireEvent.blur(link);

    focusVisible.mockReturnValue(true);
    fireEvent.focus(link);
    expect(focusVisible).toHaveBeenLastCalledWith(':focus-visible');
    expect(icon()).toHaveAttribute('data-animating', 'true');

    fireEvent.blur(link);
    expect(icon()).not.toHaveAttribute('data-animating');
  });

  it('is a rail when left as one: icons named in tooltips, the account behind its initial', () => {
    const { container } = renderShell();
    expect(container.querySelector('.shell')).toHaveAttribute('data-sidebar', 'rail');
    expect(within(aside()).getByRole('link', { name: 'Grinders' })).toHaveAttribute(
      'title',
      'Grinders',
    );
    // The row is out of sight, so out of reach.
    expect(container.querySelector('.account-line')).toHaveAttribute('inert');

    fireEvent.click(screen.getByRole('button', { name: 'Account' }));
    const pop = screen.getByRole('dialog', { name: 'Account' });
    expect(pop).toHaveTextContent('Ada');
    expect(within(pop).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });

  it('opens on its button, with labels and the account row in place of tooltips', () => {
    const { container } = renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Account' }));
    fireEvent.click(screen.getByRole('button', { name: 'Expand menu' }));
    expect(container.querySelector('.shell')).toHaveAttribute('data-sidebar', 'open');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(aside()).getByRole('link', { name: 'Grinders' })).not.toHaveAttribute('title');
    expect(container.querySelector('.account-line')).not.toHaveAttribute('inert');
    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse menu' }));
    expect(container.querySelector('.shell')).toHaveAttribute('data-sidebar', 'rail');
    // Shut by the first toggle, so it isn't back with the rail.
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // The stylesheet pads the nav's right side by what the scrollbar doesn't take, so the pills stay centred.
  it.each([
    ['a drawn scrollbar', 52, '4px'],
    ['an overlay scrollbar, as in Safari', 56, '0px'],
  ])('tells the stylesheet how wide its scrollbar gutter is, with %s', (_, clientWidth, gutter) => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(56);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(clientWidth);
    const { container } = renderShell();
    expect(container.querySelector('.nav-frame')).toHaveStyle({ '--nav-gutter': gutter });
  });

  it('measures the gutter once a hidden sidebar shows, not while it is hidden', () => {
    const observers: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          observers.push(cb);
        }
        observe() {}
        disconnect() {}
      },
    );
    // A narrow window: the sidebar isn't laid out, so it has no width.
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(0);
    const inner = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(0);
    const { container } = renderShell();
    const frame = () => container.querySelector<HTMLElement>('.nav-frame');
    expect(frame()?.style.getPropertyValue('--nav-gutter')).toBe('');

    width.mockReturnValue(56);
    inner.mockReturnValue(52);
    act(() => observers.forEach((resized) => resized()));
    expect(frame()).toHaveStyle({ '--nav-gutter': '4px' });
  });
});

describe('loading', () => {
  afterEach(() => {
    vi.useRealTimers();
    authReady = true;
    signedIn = true;
    forgetCapabilities();
  });

  const loadingAt = (path: string) => (
    <MemoryRouter initialEntries={[path]}>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </MemoryRouter>
  );
  const renderLoading = (path = '/') => render(loadingAt(path));

  it('shows nothing loading-shaped for a load that finishes quickly', () => {
    vi.useFakeTimers();
    authReady = false;
    renderLoading('/shots');
    expect(screen.queryByText('Loading page')).toBeNull();
    expect(document.querySelector('.skeleton-text')).toBeNull();
  });

  it("draws a signed-in user's menu at once, and the page's placeholders once the load runs long", () => {
    vi.useFakeTimers();
    authReady = false;
    renderLoading('/shots');
    const sidebar = within(screen.getByRole('complementary'));
    expect(sidebar.getByRole('link', { name: 'Shot log' })).toHaveClass('active');
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByText('Loading page')).toBeTruthy();
  });

  it('keeps the same shell and dashboard on screen as sign-in finishes', () => {
    rememberCapabilities('ada', { profiling: 'pressure', cloud: 'fellow' });
    authReady = false;
    const { rerender } = renderLoading();
    const sidebar = screen.getByRole('complementary');
    const link = within(sidebar).getByRole('link', { name: 'Shot log' });
    const page = screen.getByRole('heading', { name: 'Dashboard page' });
    // The last bench's rows, until this one is known to have none.
    expect(within(sidebar).getByRole('link', { name: 'Profiles' })).toBeTruthy();

    authReady = true;
    rerender(loadingAt('/'));
    expect(within(sidebar).queryByRole('link', { name: 'Profiles' })).toBeNull();
    expect(screen.getByRole('complementary')).toBe(sidebar);
    expect(within(sidebar).getByRole('link', { name: 'Shot log' })).toBe(link);
    expect(screen.getByRole('heading', { name: 'Dashboard page' })).toBe(page);
  });

  // Before Clerk knows who this is, the visitor may be headed for the landing page.
  it('keeps to the plain ground while it is not yet known who is signed in', () => {
    vi.useFakeTimers();
    authReady = false;
    signedIn = false;
    const { container } = renderLoading();
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS * 4));
    expect(container.querySelector('.boot')).toBeTruthy();
    expect(screen.queryByRole('complementary')).toBeNull();
  });
});
