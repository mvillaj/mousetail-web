import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { fakeScale } from '../../test/fakeScale';
import ScaleControl from '../ScaleControl';

let scale: ReturnType<typeof fakeScale>;
afterEach(() => scale.remove());

it('says what went wrong at each step, and always leaves a way to try again', async () => {
  scale = fakeScale();
  scale.requestDevice.mockRejectedValueOnce(new DOMException('cancelled', 'NotFoundError'));
  scale.gatt.connect.mockRejectedValueOnce(new DOMException('gone', 'NetworkError'));
  render(<ScaleControl />);
  const connect = () => userEvent.click(screen.getByRole('button', { name: 'Connect scale' }));
  const message = screen.getByRole('status');
  expect(message).toBeEmptyDOMElement();

  await connect();
  expect(message).toHaveTextContent(/^No scale picked.*not connected to another device or app/);
  await connect();
  expect(message).toHaveTextContent(/^Couldn’t connect/);

  await connect();
  expect(screen.getByRole('button', { name: 'Disconnect' })).toBeInTheDocument();
  expect(message).toBeEmptyDOMElement();
  act(() => scale.send(12.3));
  expect(screen.getByText('12.3 g')).toBeInTheDocument();

  act(() => scale.drop());
  expect(message).toHaveTextContent('The scale disconnected. Connect it again, or type the yield.');
  expect(screen.queryByText('12.3 g')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Connect scale' })).toBeEnabled();
});
