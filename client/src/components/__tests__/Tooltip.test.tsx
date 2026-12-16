import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LazyMotion } from 'motion/react';
import { describe, expect, it } from 'vitest';
import Tooltip from '../Tooltip';

describe('Tooltip', () => {
  it('is readable even when the motion engine never arrives', async () => {
    const user = userEvent.setup();
    render(
      <LazyMotion features={() => new Promise<never>(() => {})} strict>
        <Tooltip content="Peak freshness until">
          <button type="button">Tick</button>
        </Tooltip>
      </LazyMotion>,
    );
    await user.hover(screen.getByRole('button', { name: 'Tick' }));
    const popup = (await screen.findByText('Peak freshness until')).closest('.tooltip');
    expect(popup).not.toHaveStyle({ opacity: '0' });
  });

  it('opens on a tap when asked to, and closes on a tap outside', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Tooltip content="Leaning bitter" openOnPress>
          <button type="button">Cup</button>
        </Tooltip>
        <p>Elsewhere</p>
      </>,
    );
    await user.pointer({ keys: '[TouchA]', target: screen.getByRole('button', { name: 'Cup' }) });
    expect(await screen.findByText('Leaning bitter')).toBeInTheDocument();
    await user.pointer({ keys: '[TouchA]', target: screen.getByText('Elsewhere') });
    await waitFor(() => expect(screen.queryByText('Leaning bitter')).toBeNull());
  });

  it('closes on a second tap of the trigger', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Leaning bitter" openOnPress>
        <button type="button">Cup</button>
      </Tooltip>,
    );
    const cup = screen.getByRole('button', { name: 'Cup' });
    await user.pointer({ keys: '[TouchA]', target: cup });
    expect(await screen.findByText('Leaning bitter')).toBeInTheDocument();
    await user.pointer({ keys: '[TouchA]', target: cup });
    await waitFor(() => expect(screen.queryByText('Leaning bitter')).toBeNull());
  });

  it('stays shut on a tap without it', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Leaning bitter">
        <button type="button">Cup</button>
      </Tooltip>,
    );
    await user.pointer({ keys: '[TouchA]', target: screen.getByRole('button', { name: 'Cup' }) });
    expect(screen.queryByText('Leaning bitter')).toBeNull();
  });
});
