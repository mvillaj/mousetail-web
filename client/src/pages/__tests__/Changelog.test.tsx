import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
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

vi.mock('../../lib/api', () => ({
  api: vi.fn(),
  useApi: () => ({ data: [entry], error: null, loading: false, reload: vi.fn() }),
}));

describe('Changelog', () => {
  it('says which version of the app is running', () => {
    render(<Changelog />);
    expect(screen.getByText(__APP_VERSION__)).toBeTruthy();
    expect(__APP_VERSION__).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('files a new entry under the running version, and leaves an old one as it was', async () => {
    render(<Changelog />);
    await userEvent.click(screen.getByRole('button', { name: 'New entry' }));
    expect(screen.getByDisplayValue(__APP_VERSION__)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.queryByDisplayValue(__APP_VERSION__)).toBeNull();
  });
});
