import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { LazyMotion, domMax } from 'motion/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../Toast';
import { SaveButton } from '../ui';

type Props = { disabled?: boolean; edited?: boolean; initiallySaved?: boolean };
const noop = async () => {};

const tree = (onSave: () => Promise<void>, props: Props) => (
  <LazyMotion features={domMax}>
    <ToastProvider>
      <form aria-label="Test form">
        <input aria-label="Name" />
        <SaveButton label="Save changes" onSave={onSave} {...props} />
      </form>
    </ToastProvider>
  </LazyMotion>
);

const renderButton = (onSave: () => Promise<void>, props: Props = {}) =>
  render(tree(onSave, props));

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
    expect(
      within(screen.getByRole('form')).getByText('Saved', { selector: '[aria-live]' }),
    ).toBeInTheDocument();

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

  it('still shows the error toast when the save rejects with something that is not an Error', async () => {
    renderButton(() => Promise.reject(undefined));

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await act(async () => {});

    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    expect(screen.getAllByText('Not saved').length).toBeGreaterThan(0);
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
    renderButton(onSave, { disabled: true });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(onSave).not.toHaveBeenCalled();
  });

  it('shows the check from the start when the page remounted after the save', () => {
    renderButton(async () => {}, { initiallySaved: true });
    expect(screen.getByRole('button', { name: 'Saved' })).toBeInTheDocument();

    act(() => void vi.advanceTimersByTime(2000));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
  });

  it('gives the check up when the form is edited again', async () => {
    const view = renderButton(noop, { edited: false });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Saved' })).toBeInTheDocument();

    view.rerender(tree(noop, { edited: false }));
    expect(screen.getByRole('button', { name: 'Saved' })).toBeInTheDocument();
    view.rerender(tree(noop, { edited: true }));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
  });

  it("doesn't show the check when the form was edited while the save ran", async () => {
    let finish: () => void = () => {};
    const view = renderButton(() => new Promise<void>((resolve) => (finish = resolve)), {
      edited: false,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    view.rerender(tree(() => new Promise<void>((resolve) => (finish = resolve)), { edited: true }));

    await act(async () => finish());

    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Saved' })).toBeNull();
  });
});
