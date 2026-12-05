import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangelogEntry } from '@brewlab/shared';
import Changelog from '../Changelog';

vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ user: { id: 'usr_1', displayName: 'Ada Lovelace', isAdmin: true } }),
}));

const entry: ChangelogEntry = {
  id: 'chg_1',
  title: 'An older update',
  version: null,
  publishedOn: '2026-10-04',
  changes: [{ kind: 'fixed', text: 'Something small' }],
  body: '',
  authorName: 'Ada Lovelace',
  createdAt: '2026-10-04T10:00:00Z',
  updatedAt: '2026-10-04T10:00:00Z',
};

// What the server says is deployed; null until it answers.
let live: string | null = null;
vi.mock('../../lib/api', () => ({
  api: vi.fn(),
  useApi: (path: string | null) => ({
    data: path === '/changelog/version' ? { version: live } : [entry],
    error: null,
    loading: false,
    reload: vi.fn(),
  }),
}));

beforeEach(() => {
  live = null;
});

describe('Changelog', () => {
  it('says which version of the app is running', () => {
    render(<Changelog />);
    expect(screen.getByText(__APP_VERSION__)).toBeTruthy();
    expect(__APP_VERSION__).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('files a new entry under the live version, and leaves an old one as it was', async () => {
    live = __APP_VERSION__;
    render(<Changelog />);
    await userEvent.click(screen.getByRole('button', { name: 'New entry' }));
    expect(screen.getByDisplayValue(__APP_VERSION__)).toBeTruthy();
    expect(screen.queryByText(/Reload to update it/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.queryByDisplayValue(__APP_VERSION__)).toBeNull();
  });

  it('uses the version the server runs when this page is an older bundle, and says so', async () => {
    live = '9.9.9';
    render(<Changelog />);
    await userEvent.click(screen.getByRole('button', { name: 'New entry' }));
    expect(screen.getByDisplayValue('9.9.9')).toBeTruthy();
    expect(
      screen.getByText(
        `9.9.9 is live, but this page is still ${__APP_VERSION__}. Reload to update it.`,
      ),
    ).toBeTruthy();
  });

  it('falls back to its own version when the server does not say', async () => {
    render(<Changelog />);
    await userEvent.click(screen.getByRole('button', { name: 'New entry' }));
    expect(screen.getByDisplayValue(__APP_VERSION__)).toBeTruthy();
  });
});
