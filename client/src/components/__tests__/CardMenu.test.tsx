import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Pencil } from 'lucide-react';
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

  it('renders a link item as a link, and follows it', async () => {
    render(
      <MemoryRouter>
        <Routes>
          <Route
            path="/"
            element={<CardMenu label="More for Peru" items={[{ label: 'Open', to: '/peru' }]} />}
          />
          <Route path="/peru" element={<h1>Peru</h1>} />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'More for Peru' }));
    const open = screen.getByRole('menuitem', { name: 'Open' });
    expect(open).toHaveFocus();
    expect(open).toHaveAttribute('href', '/peru');
    await userEvent.click(open);
    expect(await screen.findByRole('heading', { name: 'Peru' })).toBeInTheDocument();
  });

  it('follows a link item on Space, as a button item would', async () => {
    render(
      <MemoryRouter>
        <Routes>
          <Route
            path="/"
            element={<CardMenu label="More for Peru" items={[{ label: 'Open', to: '/peru' }]} />}
          />
          <Route path="/peru" element={<h1>Peru</h1>} />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'More for Peru' }));
    await userEvent.keyboard(' ');
    expect(await screen.findByRole('heading', { name: 'Peru' })).toBeInTheDocument();
  });

  it('shows an icon beside the label, hidden from screen readers', async () => {
    render(
      <CardMenu
        label="More for Peru"
        items={[{ label: 'Edit', icon: Pencil, onSelect: vi.fn() }]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'More for Peru' }));
    const item = screen.getByRole('menuitem', { name: 'Edit' });
    expect(item.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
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
