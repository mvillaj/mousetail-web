import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import CardMenu from '../CardMenu';

function setup() {
  const edit = vi.fn();
  const remove = vi.fn();
  render(
    <>
      <CardMenu
        label="More for Peru"
        items={[
          { label: 'Edit', onSelect: edit },
          { label: 'Delete', onSelect: remove, danger: true },
        ]}
      />
      <button>Elsewhere</button>
    </>,
  );
  return { edit, remove, button: screen.getByRole('button', { name: 'More for Peru' }) };
}

describe('CardMenu', () => {
  it('opens on its button, with focus on the first item', async () => {
    const { button } = setup();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toHaveFocus();
  });

  it('runs an item, closes, and hands focus back to the button', async () => {
    const { button, remove } = setup();
    await userEvent.click(button);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(remove).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('moves with the arrow keys, wrapping at the ends', async () => {
    const { button, edit } = setup();
    await userEvent.click(button);
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveFocus();
    await userEvent.keyboard('{Home}{Enter}');
    expect(edit).toHaveBeenCalledOnce();
  });

  it('closes on Escape, back to the button', async () => {
    const { button } = setup();
    await userEvent.click(button);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('closes on a click anywhere else, running nothing', async () => {
    const { button, edit, remove } = setup();
    await userEvent.click(button);
    await userEvent.click(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(edit).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });
});
