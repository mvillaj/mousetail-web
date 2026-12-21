import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { LazyMotion, domMax } from 'motion/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../Toast';
import { SaveButton } from '../ui';

const renderButton = (onSave: () => Promise<void>, disabled?: boolean) =>
  render(
    <LazyMotion features={domMax}>
      <ToastProvider>
        <form aria-label="Test form">
          <input aria-label="Name" />
          <SaveButton label="Save changes" onSave={onSave} disabled={disabled} />
        </form>
      </ToastProvider>
    </LazyMotion>,
  );

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('SaveButton', () => {
  it('shows saving while the save runs, then a check, then the label again', async () => {
    let finish: () => void = () => {};
    const onSave = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    renderButton(onSave);

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    // A second click while saving is ignored.
    fireEvent.click(screen.getByRole('button', { name: 'Saving…' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    const saving = screen.getByRole('button', { name: 'Saving…' });
    expect(saving).toHaveAttribute('aria-disabled', 'true');
    expect(saving).toHaveAttribute('aria-busy', 'true');

    await act(async () => finish());
    expect(screen.getByRole('button', { name: 'Saved' })).toBeInTheDocument();
    expect(within(screen.getByRole('form')).getByRole('status')).toHaveTextContent('Saved');

    act(() => void vi.advanceTimersByTime(2000));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  it('puts a failure in an error toast and goes back to the label', async () => {
    renderButton(() => Promise.reject(new Error('That username is taken')));

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await act(async () => {});

    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    expect(screen.getAllByText('That username is taken').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Saved' })).toBeNull();
  });

  it('saves when Enter is pressed in a field', async () => {
    const onSave = vi.fn(async () => {});
    vi.useRealTimers();
    renderButton(onSave);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Name'), '{Enter}');

    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("doesn't save while disabled", () => {
    const onSave = vi.fn(async () => {});
    renderButton(onSave, true);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(onSave).not.toHaveBeenCalled();
  });
});
