import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import BrewLink from '../BrewLink';

const LINK = 'https://brew.link/p/tOgFKQHSPZ/espresso';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function stubClipboard(writeText: (text: string) => Promise<void>) {
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
}

it('copies the link, says so, then goes back to offering a copy', async () => {
  const writeText = vi.fn(async () => {});
  stubClipboard(writeText);
  vi.useFakeTimers();
  render(<BrewLink link={LINK} name="Lever" />);

  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy link' })));
  expect(writeText).toHaveBeenCalledWith(LINK);
  expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
  expect(screen.getByRole('status')).toHaveTextContent('Link copied');

  await act(async () => vi.advanceTimersByTime(2000));
  expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy();
});

it('says when the clipboard refused the link', async () => {
  stubClipboard(async () => {
    throw new Error('Not allowed');
  });
  render(<BrewLink link={LINK} name="Lever" />);

  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy link' })));
  expect(screen.getByRole('button', { name: 'Couldn’t copy' })).toBeTruthy();
  expect(screen.getByRole('status')).toHaveTextContent('Couldn’t copy the link');
});
