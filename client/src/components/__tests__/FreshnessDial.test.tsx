import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LazyMotion, domMax } from 'motion/react';
import { describe, expect, it } from 'vitest';
import FreshnessDial from '../FreshnessDial';
import { daysOffRoast, shortDate } from '../../lib/format';

type Props = Parameters<typeof FreshnessDial>[0];
const renderDial = (props: Partial<Props>) =>
  render(
    <LazyMotion features={domMax}>
      <FreshnessDial
        roastDate="2026-11-28"
        roastLevel={null}
        days={10}
        finishedAt={null}
        {...props}
      />
    </LazyMotion>,
  );

describe('FreshnessDial', () => {
  it('marks where peak freshness starts and ends, with the dates', () => {
    renderDial({});
    expect(
      screen.getByRole('img', { name: '10 days off roast, in its window' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: `Peak freshness from: day 5, ${shortDate('2026-12-03')}`,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: `Peak freshness until: day 30, ${shortDate('2026-12-28')}`,
      }),
    ).toBeInTheDocument();
  });

  it('moves the peak to suit the roast, and says so', () => {
    renderDial({ roastLevel: 'light', days: 6 });
    expect(
      screen.getByRole('img', { name: '6 days off roast, still resting' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: `Peak freshness from: day 8, ${shortDate('2026-12-06')}, for a light roast`,
      }),
    ).toBeInTheDocument();
  });

  it('names a tick in a tooltip on hover', async () => {
    const user = userEvent.setup();
    renderDial({ roastLevel: 'dark' });
    await user.hover(screen.getByRole('button', { name: /^Peak freshness until/ }));
    const tip = await screen.findByText('Peak freshness until');
    expect(tip.parentElement).toHaveTextContent(
      `Day 18 · ${shortDate('2026-12-16')}for a dark roast`,
    );
  });

  it('pauses in the freezer, and claims no peak dates once a bag has been frozen', () => {
    renderDial({ frozenSince: '2026-12-01', freezerTime: true });
    expect(
      screen.getByRole('img', {
        name: `10 days off roast, in its window, paused in the freezer since ${shortDate('2026-12-01')}`,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Peak freshness from: day 5, freezer time left out' }),
    ).toBeInTheDocument();
  });

  it('says a bag without a roast date is in the freezer', () => {
    renderDial({ roastDate: null, days: null, frozenSince: '2026-12-01' });
    expect(
      screen.getByRole('img', {
        name: `In the freezer since ${shortDate('2026-12-01')}, no roast date on this bag`,
      }),
    ).toBeInTheDocument();
  });

  it('has no ticks for a finished bag or one without a roast date', () => {
    const { unmount } = renderDial({ finishedAt: '2026-12-05' });
    expect(screen.queryByRole('button')).toBeNull();
    unmount();
    renderDial({ roastDate: null, days: null });
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows no ticks when the roast date cannot be read', () => {
    renderDial({ roastDate: 'last week', days: daysOffRoast('last week') });
    expect(screen.getByRole('img', { name: 'No roast date on this bag' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
