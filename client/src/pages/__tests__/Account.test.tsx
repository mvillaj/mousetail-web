import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LazyMotion, domMax } from 'motion/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicUser } from '@brewlab/shared';
import { ThemeProvider } from '../../lib/theme';
import { ToastProvider } from '../../components/Toast';
import Account from '../Account';

const local: PublicUser = {
  id: 'usr_1',
  email: 'ada@example.com',
  displayName: 'Ada Lovelace',
  realName: 'Ada Lovelace',
  username: null,
  showRealName: false,
  createdAt: '2026-01-02T00:00:00.000Z',
  isAdmin: false,
  onboardedAt: '2026-01-02T00:00:00.000Z',
  tempUnit: 'F',
  lastSeenAnnouncement: null,
  lastPresentedAnnouncement: null,
};

const setUser = vi.fn();
const logout = vi.fn();
const openUserProfile = vi.fn();
let clerkUser: {
  firstName: string | null;
  lastName: string | null;
  updatedAt: Date;
  primaryEmailAddress: { emailAddress: string } | null;
  reload: ReturnType<typeof vi.fn>;
};

let authUser: PublicUser = local;
vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ user: authUser, setUser, logout }),
}));

vi.mock('@clerk/clerk-react', () => ({
  useUser: () => ({ user: clerkUser }),
  useClerk: () => ({ openUserProfile }),
}));

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

function stubFetch(handler: (url: string, init?: RequestInit) => Response) {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => handler(url, init));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const renderPage = () =>
  render(
    <MemoryRouter>
      <ThemeProvider>
        <LazyMotion features={domMax}>
          <ToastProvider>
            <Account />
          </ToastProvider>
        </LazyMotion>
      </ThemeProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  authUser = local;
  clerkUser = {
    firstName: 'Ada',
    lastName: 'Lovelace',
    updatedAt: new Date('2026-10-01T00:00:00Z'),
    primaryEmailAddress: { emailAddress: 'ada@example.com' },
    reload: vi.fn(async () => ({
      ...clerkUser,
      firstName: 'Augusta',
      updatedAt: new Date('2026-10-11T00:00:00Z'),
    })),
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('Account page', () => {
  it("prefills the form from Clerk and won't save until something changes", () => {
    stubFetch(() => json(404));
    renderPage();
    expect(screen.getByLabelText('First name')).toHaveValue('Ada');
    expect(screen.getByLabelText('Last name')).toHaveValue('Lovelace');
    // Shown, not editable: there is no email textbox to type into.
    expect(screen.getByRole('group', { name: 'Email' })).toHaveTextContent('ada@example.com');
    expect(screen.queryByRole('textbox', { name: 'Email' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('saves the temperature unit on the tap and takes the account it returns', async () => {
    const celsius: PublicUser = { ...local, tempUnit: 'C' };
    const fetch = stubFetch((url) =>
      url === '/api/auth/me/temp-unit' ? json(200, celsius) : json(404),
    );
    renderPage();
    expect(screen.getByRole('button', { name: '°F' })).toHaveAttribute('aria-pressed', 'true');
    // Already chosen, so there is nothing to save.
    fireEvent.click(screen.getByRole('button', { name: '°F' }));
    expect(fetch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '°C' }));
    expect(screen.getByRole('button', { name: '°C' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(setUser).toHaveBeenCalledWith(celsius));
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({ tempUnit: 'C' });
  });

  it('goes back to the saved unit and says why when the change fails', async () => {
    stubFetch(() => json(500, { error: 'The server fell over' }));
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '°C' }));
    expect(await screen.findByText('The server fell over')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '°F' })).toHaveAttribute('aria-pressed', 'true');
    expect(setUser).not.toHaveBeenCalled();
  });

  it('can clear both names, as signup leaves them optional', async () => {
    const fetch = stubFetch((url, init) =>
      url === '/api/auth/me' && init?.method === 'PATCH' ? json(200, local) : json(404),
    );
    renderPage();
    fireEvent.change(screen.getByLabelText('First name'), { target: { value: '   ' } });
    fireEvent.change(screen.getByLabelText('Last name'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('button', { name: 'Saved' })).toBeInTheDocument();
    const patch = fetch.mock.calls.find(([url]) => url === '/api/auth/me');
    expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ firstName: '', lastName: '' });
  });

  it('sends trimmed names to the server and takes the profile it returns', async () => {
    const renamed = { ...local, displayName: 'Augusta Lovelace' };
    const fetch = stubFetch((url, init) =>
      url === '/api/auth/me' && init?.method === 'PATCH' ? json(200, renamed) : json(404),
    );
    renderPage();

    fireEvent.change(screen.getByLabelText('First name'), { target: { value: '  Augusta ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('button', { name: 'Saved' })).toBeInTheDocument();
    const patch = fetch.mock.calls.find(([url]) => url === '/api/auth/me');
    expect(JSON.parse(String(patch?.[1]?.body))).toEqual({
      firstName: 'Augusta',
      lastName: 'Lovelace',
    });
    expect(setUser).toHaveBeenCalledWith(renamed);
    expect(clerkUser.reload).toHaveBeenCalled();
    // Our own save must not set off a second round trip to resync.
    expect(fetch.mock.calls.some(([url]) => url === '/api/auth/me/sync')).toBe(false);
  });

  it("shows Clerk's refusal and leaves the local profile alone", async () => {
    stubFetch(() => json(422, { error: 'first_name is not a valid parameter' }));
    renderPage();
    fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'Augusta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('first_name is not a valid parameter')).toBeInTheDocument();
    expect(setUser).not.toHaveBeenCalled();
  });

  it("opens Clerk's own dialog for email, password and sign-in", () => {
    stubFetch(() => json(404));
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Manage sign-in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(openUserProfile).toHaveBeenCalledTimes(2);
  });

  it('pulls the account across when Clerk has an email the local copy lacks', async () => {
    clerkUser.primaryEmailAddress = { emailAddress: 'new@example.com' };
    const synced = { ...local, email: 'new@example.com' };
    const fetch = stubFetch((url) => (url === '/api/auth/me/sync' ? json(200, synced) : json(404)));
    renderPage();
    await waitFor(() => expect(setUser).toHaveBeenCalledWith(synced));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('does not sync on open when nothing has changed', async () => {
    const fetch = stubFetch(() => json(404));
    renderPage();
    await new Promise((r) => setTimeout(r, 0));
    expect(fetch).not.toHaveBeenCalled();
  });

  describe('public identity', () => {
    it('previews initials by default and the username or real name as they change', () => {
      stubFetch(() => json(404));
      renderPage();
      expect(screen.getByText('A.L.')).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'countess' } });
      expect(screen.getByText('countess', { selector: 'strong' })).toBeInTheDocument();
      fireEvent.click(screen.getByLabelText('Show my profile name, Ada Lovelace, instead'));
      expect(screen.getByText('Ada Lovelace', { selector: 'strong' })).toBeInTheDocument();
    });

    it('offers no real-name option without a first or last name, and never shows the email prefix', () => {
      authUser = { ...local, displayName: 'ada', realName: null };
      stubFetch(() => json(404));
      renderPage();
      expect(screen.queryByLabelText(/^Show my profile name/)).toBeNull();
      expect(screen.getByText('A Mousetail brewer', { selector: 'strong' })).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'countess' } });
      expect(screen.getByText('countess', { selector: 'strong' })).toBeInTheDocument();
    });

    it('drops a real-name opt-in the server turned off when the name was cleared', async () => {
      // Rendered opted in, then the name is cleared and the server returns the opt-in off.
      authUser = { ...local, showRealName: true };
      const fetch = stubFetch((url, init) =>
        url === '/api/auth/me/public-identity' && init?.method === 'PATCH'
          ? json(200, { ...local, realName: null, username: 'countess' })
          : json(404),
      );
      const { rerender } = renderPage();
      authUser = { ...local, displayName: 'ada', realName: null, showRealName: false };
      rerender(
        <MemoryRouter>
          <ThemeProvider>
            <LazyMotion features={domMax}>
              <ToastProvider>
                <Account />
              </ToastProvider>
            </LazyMotion>
          </ThemeProvider>
        </MemoryRouter>,
      );
      expect(screen.getByRole('button', { name: 'Save public identity' })).toBeDisabled();

      fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'countess' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save public identity' }));
      expect(await screen.findByRole('button', { name: 'Saved' })).toBeInTheDocument();
      const patch = fetch.mock.calls.find(([url]) => url === '/api/auth/me/public-identity');
      expect(JSON.parse(String(patch?.[1]?.body))).toEqual({
        username: 'countess',
        showRealName: false,
      });
    });

    it('asks again after a cleared name is added back, rather than re-ticking the opt-in', async () => {
      authUser = { ...local, showRealName: true };
      const fetch = stubFetch((url, init) =>
        url === '/api/auth/me/public-identity' && init?.method === 'PATCH'
          ? json(200, { ...local, username: 'countess' })
          : json(404),
      );
      const page = () => (
        <MemoryRouter>
          <ThemeProvider>
            <LazyMotion features={domMax}>
              <ToastProvider>
                <Account />
              </ToastProvider>
            </LazyMotion>
          </ThemeProvider>
        </MemoryRouter>
      );
      const { rerender } = renderPage();
      // Cleared, then added back: the server keeps the opt-in off throughout.
      authUser = { ...local, displayName: 'ada', realName: null, showRealName: false };
      rerender(page());
      authUser = { ...local, showRealName: false };
      rerender(page());

      expect(screen.getByLabelText(/^Show my profile name/)).not.toBeChecked();
      expect(screen.getByText('A.L.', { selector: 'strong' })).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'countess' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save public identity' }));
      expect(await screen.findByRole('button', { name: 'Saved' })).toBeInTheDocument();
      const patch = fetch.mock.calls.find(([url]) => url === '/api/auth/me/public-identity');
      expect(JSON.parse(String(patch?.[1]?.body))).toEqual({
        username: 'countess',
        showRealName: false,
      });
    });

    it.each([
      ['a b', 'Use 3 to 30 letters, numbers, underscores or periods'],
      ['A.L.', "A username can't look like initials"],
      ['Mousetail', 'That username is reserved'],
    ])('will not save %j and says why', (value, why) => {
      stubFetch(() => json(404));
      renderPage();
      fireEvent.change(screen.getByLabelText('Username'), { target: { value } });
      expect(screen.getByLabelText('Username')).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByLabelText('Username')).toHaveAccessibleDescription(why);
      expect(screen.getByRole('button', { name: 'Save public identity' })).toBeDisabled();
    });

    it('saves the trimmed username and takes the account it returns', async () => {
      const named = { ...local, username: 'countess' };
      const fetch = stubFetch((url, init) =>
        url === '/api/auth/me/public-identity' && init?.method === 'PATCH'
          ? json(200, named)
          : json(404),
      );
      renderPage();
      fireEvent.change(screen.getByLabelText('Username'), { target: { value: ' countess ' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save public identity' }));

      expect(await screen.findByRole('button', { name: 'Saved' })).toBeInTheDocument();
      const patch = fetch.mock.calls.find(([url]) => url === '/api/auth/me/public-identity');
      expect(JSON.parse(String(patch?.[1]?.body))).toEqual({
        username: 'countess',
        showRealName: false,
      });
      expect(setUser).toHaveBeenCalledWith(named);
    });

    it('shows a taken username and leaves the account alone', async () => {
      stubFetch(() => json(409, { error: 'That username is taken' }));
      renderPage();
      fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'countess' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save public identity' }));

      expect((await screen.findAllByText('That username is taken')).length).toBeGreaterThan(0);
      expect(setUser).not.toHaveBeenCalled();
    });
  });

  describe('Delete account', () => {
    const confirmBox = () => screen.getByLabelText('Type “delete” to confirm');
    const deleteButton = () => screen.getByRole('button', { name: 'Delete my account' });

    it('stays disabled until the confirmation word is typed', () => {
      stubFetch(() => json(404));
      renderPage();
      expect(deleteButton()).toBeDisabled();
      fireEvent.change(confirmBox(), { target: { value: 'delet' } });
      expect(deleteButton()).toBeDisabled();
      fireEvent.change(confirmBox(), { target: { value: ' Delete ' } });
      expect(deleteButton()).toBeEnabled();
    });

    it('deletes on the server, then signs out', async () => {
      const fetch = stubFetch((url, init) =>
        url === '/api/auth/me' && init?.method === 'DELETE' ? json(204) : json(404),
      );
      renderPage();
      fireEvent.change(confirmBox(), { target: { value: 'delete' } });
      fireEvent.click(deleteButton());

      await waitFor(() => expect(logout).toHaveBeenCalled());
      expect(
        fetch.mock.calls.some(([url, init]) => url === '/api/auth/me' && init?.method === 'DELETE'),
      ).toBe(true);
    });

    it('shows the failure and stays signed in', async () => {
      stubFetch(() =>
        json(502, {
          error:
            'Your Mousetail data is deleted, but your sign-in could not be removed. Try again.',
        }),
      );
      renderPage();
      fireEvent.change(confirmBox(), { target: { value: 'delete' } });
      fireEvent.click(deleteButton());

      expect(await screen.findByText(/sign-in could not be removed/)).toBeInTheDocument();
      expect(logout).not.toHaveBeenCalled();
      expect(deleteButton()).toBeEnabled();
    });
  });
});
