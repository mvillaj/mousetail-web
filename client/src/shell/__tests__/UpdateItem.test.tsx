import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_MACHINE_CAPABILITIES } from '@brewlab/shared';
import { ThemeProvider } from '../../lib/theme';
import Nav from '../Nav';
import TopMenu from '../TopMenu';
import { navFor } from '../navLinks';

const app = vi.hoisted(() => ({ ready: false }));
vi.mock('../../hooks/useUpdateReady', () => ({ useUpdateReady: () => app.ready }));

const groups = navFor(NO_MACHINE_CAPABILITIES);

describe.each([
  ['the sidebar and the installed app’s sheet', 'button', () => <Nav groups={groups} />],
  ['the phone menu', 'menuitem', () => <TopMenu groups={groups} header={{ current: null }} />],
])('Update Mousetail in %s', (_where, role, menu) => {
  beforeEach(() => {
    app.ready = false;
  });

  function open() {
    render(
      <MemoryRouter>
        <ThemeProvider>{menu()}</ThemeProvider>
      </MemoryRouter>,
    );
    const trigger = screen.queryByRole('button', { name: 'Menu' });
    if (trigger) fireEvent.click(trigger);
  }

  it('is there only when an update is ready', async () => {
    app.ready = true;
    open();
    expect(await screen.findByRole(role, { name: 'Update Mousetail' })).toBeInTheDocument();
  });

  it('is left out otherwise', async () => {
    open();
    await screen.findByText('Dashboard');
    expect(screen.queryByText('Update Mousetail')).toBeNull();
  });
});
