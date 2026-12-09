import { render, screen } from '@testing-library/react';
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
});
