import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { LazyMotion, MotionGlobalConfig, domMax } from 'motion/react';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ToastProvider, useToast, type ToastInput } from '../Toast';

beforeAll(() => {
  // Exits finish at once, so a dismissed toast leaves the DOM straight away.
  MotionGlobalConfig.skipAnimations = true;
});
afterAll(() => {
  MotionGlobalConfig.skipAnimations = false;
});

let show: (t: ToastInput) => number = () => 0;
function Grab() {
  const toast = useToast();
  useEffect(() => {
    show = toast;
  }, [toast]);
  return null;
}

const renderToaster = () =>
  render(
    <LazyMotion features={domMax}>
      <ToastProvider>
        <Grab />
      </ToastProvider>
    </LazyMotion>,
  );

describe('Toast', () => {
  it('announces its title and description politely', () => {
    renderToaster();
    act(
      () =>
        void show({ title: 'Ratio set to 1:5', description: '1:8 is past what the ES1 takes.' }),
    );
    const toast = screen.getByRole('status');
    expect(toast).toHaveTextContent('Ratio set to 1:5');
    expect(toast).toHaveTextContent('1:8 is past what the ES1 takes.');
    expect(screen.getByRole('region', { name: 'Notifications' })).toBeInTheDocument();
  });

  it('raises errors as alerts', () => {
    renderToaster();
    act(() => void show({ kind: 'error', title: 'Could not save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save');
  });

  it('goes when its close button is pressed', async () => {
    renderToaster();
    act(() => void show({ title: 'Saved' }));
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    await waitFor(() =>
      expect(within(screen.getByRole('list')).queryByText('Saved')).not.toBeInTheDocument(),
    );
  });

  it('goes when its timer runs out, and the timer runs for its duration', async () => {
    renderToaster();
    act(() => void show({ title: 'Saved', duration: 2500 }));
    const timer = screen.getByTestId('toast-progress');
    expect(timer).toHaveStyle({ animationDuration: '2500ms' });
    // jsdom has no AnimationEvent, so React listens for the prefixed name.
    fireEvent(timer, new Event('webkitAnimationEnd', { bubbles: true }));
    await waitFor(() =>
      expect(within(screen.getByRole('list')).queryByText('Saved')).not.toBeInTheDocument(),
    );
  });

  it('keeps an error up longer than a confirmation', () => {
    renderToaster();
    act(() => void show({ kind: 'success', title: 'Saved' }));
    act(() => void show({ kind: 'error', title: 'Not saved' }));
    const [error, success] = screen.getAllByTestId('toast-progress');
    expect(Number.parseInt(error.style.animationDuration)).toBeGreaterThan(
      Number.parseInt(success.style.animationDuration),
    );
  });

  it('holds every timer and fans out while the stack is focused', async () => {
    renderToaster();
    act(() => void show({ title: 'First' }));
    act(() => void show({ title: 'Second' }));
    const stack = screen.getByRole('list');
    expect(stack).not.toHaveAttribute('data-paused');
    // Focus reaches the stack from the keyboard; hovering works the same way.
    act(() => screen.getAllByRole('button', { name: 'Dismiss notification' })[0].focus());
    expect(stack).toHaveAttribute('data-paused');
    expect(stack).toHaveAttribute('data-expanded');
  });

  it('puts the newest in front and tucks the older one behind it', () => {
    renderToaster();
    act(() => void show({ title: 'Older' }));
    act(() => void show({ title: 'Newer' }));
    const [front, back] = screen.getAllByRole('listitem');
    expect(front).toHaveTextContent('Newer');
    expect(front).not.toHaveAttribute('data-behind');
    expect(back).toHaveAttribute('data-behind');
  });

  it('announces through a live region that was already on the page', () => {
    renderToaster();
    const polite = screen.getByRole('status');
    expect(polite).toBeEmptyDOMElement();
    act(
      () =>
        void show({ title: 'Ratio set to 1:5', description: '1:8 is past what the ES1 takes.' }),
    );
    expect(screen.getByRole('status')).toBe(polite);
    expect(polite).toHaveTextContent('Ratio set to 1:5. 1:8 is past what the ES1 takes.');
    // The card itself is not a second live region, so it isn't read twice.
    expect(screen.getByRole('listitem')).not.toHaveAttribute('role');
  });

  it('lets go of the stack when its last toast leaves with focus in it', async () => {
    renderToaster();
    act(() => void show({ title: 'First' }));
    act(() => screen.getByRole('button', { name: 'Dismiss notification' }).focus());
    expect(screen.getByRole('list')).toHaveAttribute('data-paused');
    // The timer runs out while the close button has focus: it leaves with no blur.
    fireEvent(
      screen.getByTestId('toast-progress'),
      new Event('webkitAnimationEnd', { bubbles: true }),
    );
    await waitFor(() =>
      expect(within(screen.getByRole('list')).queryByText('First')).not.toBeInTheDocument(),
    );
    act(() => void show({ title: 'Second' }));
    expect(screen.getByRole('list')).not.toHaveAttribute('data-paused');
  });

  it('lets go of focus when closed with a click, so the stack stops holding', async () => {
    renderToaster();
    act(() => void show({ title: 'Older' }));
    act(() => void show({ title: 'Newer' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Dismiss notification' })[0]);
    await waitFor(() =>
      expect(within(screen.getByRole('list')).queryByText('Newer')).not.toBeInTheDocument(),
    );
    // The pointer moves off; focus mustn't hold it open in its place.
    await userEvent.unhover(screen.getByRole('list'));
    expect(document.activeElement).toBe(document.body);
    expect(screen.getByRole('list')).not.toHaveAttribute('data-paused');
  });

  it('moves focus to the next toast when closed from the keyboard', async () => {
    renderToaster();
    act(() => void show({ title: 'Older' }));
    act(() => void show({ title: 'Newer' }));
    const [front, back] = screen.getAllByRole('button', { name: 'Dismiss notification' });
    act(() => front.focus());
    await userEvent.keyboard('{Enter}');
    expect(back).toHaveFocus();
  });

  it('hands focus back to where it came from when the last one is closed', async () => {
    render(
      <LazyMotion features={domMax}>
        <ToastProvider>
          <Grab />
          <button type="button">Elsewhere</button>
        </ToastProvider>
      </LazyMotion>,
    );
    act(() => void show({ title: 'Only' }));
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    act(() => elsewhere.focus());
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Dismiss notification' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(elsewhere).toHaveFocus();
  });

  it('needs its provider', () => {
    expect(() => render(<Grab />)).toThrow('useToast must be used inside ToastProvider');
  });
});
