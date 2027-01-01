import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useScale } from '../../hooks/useScale';
import { clearScaleShot, connectScale, disconnectScale, scaleState } from '../../lib/scale';
import { fakeScale } from '../../test/fakeScale';
import ScalePanel from '../ScalePanel';

// One for all the tests: the app remembers the scale it connected to.
const scale = fakeScale();
let now = 0;
let grams = 0;

const pour = (seconds: number, gPerS: number) =>
  act(() => {
    for (let i = 0; i < seconds * 10; i++) {
      now += 100;
      grams += gPerS / 10;
      scale.send(Math.round(grams * 10) / 10);
    }
  });
const pull = () => {
  pour(2, 0);
  pour(20, 1.8);
  pour(3, 0);
};
// As the form does, it keeps the shot the scale reports.
function Page({ targetG }: { targetG: number | null }) {
  return <ScalePanel targetG={targetG} captured={useScale((s) => s.shot)} />;
}
const panel = () => screen.getByRole('group', { name: 'Your scale' });
const says = () => within(panel()).getByRole('status').textContent;
const figure = (term: string) =>
  within(panel()).queryByText(term, { selector: 'dt' })?.closest('div')?.querySelector('dd')
    ?.textContent;
const reading = () => panel().querySelector('.scale-panel-weight')?.textContent;
const graph = () => within(panel()).getByRole('img', { name: /^Weight/ });
const axis = (side: string) => panel().querySelector(`[data-side="${side}"]`)?.textContent;

function start(targetG: number | null = 36) {
  return render(<Page targetG={targetG} />);
}

beforeEach(() => {
  // On from the last test: a pour is known by when it began.
  now += 60_000;
  grams = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  act(() => {
    disconnectScale();
    clearScaleShot();
  });
  vi.restoreAllMocks();
});
afterAll(() => scale.remove());

describe('ScalePanel', () => {
  it('opens with the scale, ready, and leaves when it is disconnected on purpose', async () => {
    start();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    await act(connectScale);
    act(() => scale.send(0.2));
    expect(says()).toBe('Ready when you are.');
    expect(reading()).toBe('0.2g of 36 g');
    expect(graph()).toHaveAccessibleName('Weight: none yet, Flow: none yet, Target: 36 g');
    act(disconnectScale);
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it('has no target without a profile', async () => {
    start(null);
    await act(connectScale);
    act(() => scale.send(0));
    expect(reading()).toBe('0.0g');
    expect(graph()).not.toHaveAccessibleName(/Target/);
  });

  it('draws the pour as it lands, then holds up the whole of it', async () => {
    start();
    await act(connectScale);
    pour(2, 0);
    pour(10, 1.8);
    expect(says()).toBe('Pouring');
    expect(reading()).toBe('18.0g of 36 g');
    expect(figure('Pour time')).toBe('10 s');
    expect(figure('Flow')).toMatch(/^1\.[789] g\/s$/);
    expect(screen.getByRole('button', { name: 'Tare' })).toBeDisabled();
    pour(10, 1.8);
    pour(3, 0);
    expect(says()).toBe('Got it. Now add your shot time.');
    expect(graph()).toHaveAccessibleName(/^Weight: 36 g, Flow: peak 1\.[89] g\/s/);

    // The cup comes off to be tasted.
    act(() => {
      now += 100;
      scale.send(-80);
    });
    expect(reading()).toBe('36.0g of 36 g');
  });

  it('goes live again after a tare, and keeps the shot', async () => {
    start();
    await act(connectScale);
    pull();
    await userEvent.click(screen.getByRole('button', { name: 'Tare' }));
    grams = 0;
    pour(1, 0);
    expect(reading()).toBe('0.0g of 36 g');
    expect(says()).toBe('Ready when you are.');
    expect(figure('Captured')).toBe('36 g');
    expect(graph()).toHaveAccessibleName(/^Weight: 36 g,/);
  });

  it('is not taken over by a knock, only by another pour', async () => {
    start();
    await act(connectScale);
    pull();
    grams = 0;
    pour(4, 0);
    pour(2, 1);
    expect(graph()).toHaveAccessibleName(/^Weight: 36 g,/);
    pour(4, 1);
    expect(says()).toBe('Pouring');
    expect(graph()).toHaveAccessibleName(/^Weight: 6 g,/);
  });

  it('keeps a shot that finished before the scale was lost', async () => {
    start();
    await act(connectScale);
    pull();
    act(() => scale.drop());
    expect(says()).toBe('Your scale disconnected, but this shot is safe.');
    expect(reading()).toBe('36.0g of 36 g');
    expect(screen.queryByRole('button', { name: 'Tare' })).not.toBeInTheDocument();

    await act(connectScale);
    act(() => scale.send(1.5));
    expect(reading()).toBe('1.5g of 36 g');
    expect(figure('Captured')).toBe('36 g');
  });

  it('shows a pour cut short without capturing it, until the next one', async () => {
    start();
    await act(connectScale);
    pour(2, 0);
    pour(10, 1.8);
    act(() => scale.drop());
    expect(says()).toMatch(/^We lost your scale mid-pour\. It last read 18 g\./);
    expect(graph()).toHaveAccessibleName(/^Weight: 18 g,/);

    await act(connectScale);
    expect(says()).toMatch(/^We lost your scale mid-pour/);
    grams = 0;
    pour(2, 0);
    pour(5, 1.8);
    expect(says()).toBe('Pouring');
    expect(graph()).toHaveAccessibleName(/^Weight: 9 g,/);
  });

  it('says so when a later pour is lost, beside the shot it still has', async () => {
    start();
    await act(connectScale);
    pull();
    grams = 0;
    pour(4, 0);
    pour(10, 1.8);
    act(() => scale.drop());
    expect(says()).toMatch(
      /^We lost your scale mid-pour\. The yield below is from the pour before\./,
    );
    expect(graph()).toHaveAccessibleName(/^Weight: 36 g,/);
  });

  it('still calls a shot safe when only its late drips are lost', async () => {
    start();
    await act(connectScale);
    pull();
    pour(1, 0.8);
    expect(says()).toBe('Pouring');
    act(() => scale.drop());
    expect(says()).toBe('Your scale disconnected, but this shot is safe.');
  });

  it('leaves out a cup that was not tared while it pours', async () => {
    start();
    await act(connectScale);
    grams = 80;
    pour(4, 0);
    expect(reading()).toBe('80.0g of 36 g');
    pour(10, 1.8);
    expect(reading()).toBe('18.0g of 36 g');
  });

  it('shows the live weight after a pour the form did not take', async () => {
    const { rerender } = render(<ScalePanel targetG={36} captured={null} />);
    await act(connectScale);
    pull();
    const first = scaleState().shot;
    rerender(<ScalePanel targetG={36} captured={first} />);
    grams = 0;
    pour(4, 0);
    pour(20, 3);
    pour(3, 0);
    expect(reading()).toBe('60.0g of 36 g');
    expect(figure('Captured')).toBe('36 g');
  });

  it('says so when the scale is lost with nothing on it', async () => {
    start();
    await act(connectScale);
    act(() => scale.drop());
    expect(says()).toBe('Your scale disconnected. Reconnect it, or type the yield yourself.');
  });

  it('grows its axes with the pour, and never shrinks them', async () => {
    start(null);
    await act(connectScale);
    pour(2, 0);
    expect([axis('left'), axis('right')]).toEqual(['10203040', '1234']);
    pour(6, 7);
    expect([axis('left'), axis('right')]).toEqual(['15304560', '2468']);
    // Slower from here, so the flow shown has peaked.
    pour(30, 0.3);
    expect(axis('right')).toBe('2468');
  });

  it('hides the tare from a scale that takes no commands', async () => {
    scale.withoutCommands();
    start();
    await act(connectScale);
    expect(panel()).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tare' })).not.toBeInTheDocument();
  });
});
