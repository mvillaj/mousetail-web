import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LazyMotion, domMax } from 'motion/react';
import { describe, expect, it } from 'vitest';
import Checkbox from '../Checkbox';

function Labelled() {
  const [checked, setChecked] = useState(false);
  return (
    <LazyMotion features={domMax}>
      <label>
        <Checkbox checked={checked} onCheckedChange={setChecked} />
        Publish it
      </label>
    </LazyMotion>
  );
}

describe('Checkbox', () => {
  it('is named by its label and toggles on click', async () => {
    const user = userEvent.setup();
    render(<Labelled />);
    const box = screen.getByRole('checkbox', { name: 'Publish it' });
    expect(box).not.toBeChecked();
    await user.click(box);
    expect(box).toBeChecked();
    await user.click(box);
    expect(box).not.toBeChecked();
  });

  it('toggles when its label text is clicked', async () => {
    const user = userEvent.setup();
    render(<Labelled />);
    await user.click(screen.getByText('Publish it'));
    expect(screen.getByRole('checkbox', { name: 'Publish it' })).toBeChecked();
  });

  it('toggles from the keyboard', async () => {
    const user = userEvent.setup();
    render(<Labelled />);
    await user.tab();
    await user.keyboard(' ');
    expect(screen.getByRole('checkbox', { name: 'Publish it' })).toBeChecked();
  });
});
