import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import MakeActive from '../MakeActive';

const sent = { deviceId: 'FS_1', fellowProfileId: 'fp_1', active: false };
const NAME = 'Activate';

const answerWith = (...answers: Response[]) => {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => answers.shift()!);
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

afterEach(() => vi.unstubAllGlobals());

it('offers nothing when the profile is already active, or Fellow gave no id for it', () => {
  const { container, rerender } = render(<MakeActive sent={{ ...sent, active: true }} />);
  expect(container).toBeEmptyDOMElement();
  rerender(<MakeActive sent={{ ...sent, fellowProfileId: '' }} />);
  expect(container).toBeEmptyDOMElement();
});

it('says it is active once the machine has it, keeps focus, and cannot be sent twice', async () => {
  const fetch = answerWith(new Response('{"activeProfileId":"fp_1"}', { status: 200 }));
  render(<MakeActive sent={sent} />);

  await userEvent.click(screen.getByRole('button', { name: NAME }));
  const done = await screen.findByRole('button', { name: 'Active' });
  expect(done).toHaveFocus();
  expect(screen.getByRole('status')).toHaveTextContent(
    'This is now the active profile on your ES1.',
  );

  await userEvent.click(done);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('shows why it failed and can be tried again', async () => {
  answerWith(
    new Response('{"error":"Fellow is down."}', { status: 424 }),
    new Response('{"activeProfileId":"fp_1"}', { status: 200 }),
  );
  render(<MakeActive sent={sent} />);

  await userEvent.click(screen.getByRole('button', { name: NAME }));
  expect(await screen.findByText(/Fellow is down\./)).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: NAME }));
  expect(await screen.findByRole('button', { name: 'Active' })).toBeInTheDocument();
  expect(screen.queryByText(/Fellow is down\./)).not.toBeInTheDocument();
});
