import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import About from '../About';

vi.mock('../../lib/auth', () => ({ useAuth: () => ({ user: null }) }));

describe('About', () => {
  it('says what Mousetail is and that it is independent of Fellow', () => {
    render(<About />, { wrapper: MemoryRouter });
    expect(screen.getByRole('heading', { level: 1, name: 'About Mousetail' })).toBeTruthy();
    expect(screen.getByText(/I'm not affiliated with Fellow/)).toBeTruthy();
  });

  it('links to the source code', () => {
    render(<About />, { wrapper: MemoryRouter });
    expect(screen.getByRole('link', { name: 'GitHub' })).toHaveAttribute(
      'href',
      'https://github.com/mvillaj/mousetail-web',
    );
  });

  it('gives the contact address as a mail link', () => {
    render(<About />, { wrapper: MemoryRouter });
    expect(screen.getByRole('link', { name: 'hello@mousetail.app' })).toHaveAttribute(
      'href',
      'mailto:hello@mousetail.app',
    );
  });
});
