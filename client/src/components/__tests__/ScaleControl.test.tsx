import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeScale } from '../../test/fakeScale';

let scale: ReturnType<typeof fakeScale>;
beforeEach(async () => {
  scale = fakeScale();
  // The connection lives in the module and remembers its scale, so each test starts a new one.
  vi.resetModules();
  const { default: ScaleControl } = await import('../ScaleControl');
  render(<ScaleControl />);
});
afterEach(() => scale.remove());

const control = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => userEvent.click(control(name));
const message = () => screen.getByRole('status');
const ON = 'BOOKOO_SC_U, connected';

it('goes back to where it was, saying nothing, when the list of scales is closed', async () => {
  scale.requestDevice.mockRejectedValueOnce(new DOMException('cancelled', 'NotFoundError'));
  expect(message()).toBeEmptyDOMElement();
  await press('Connect scale');
  expect(scale.requestDevice).toHaveBeenCalledOnce();
  expect(control('Connect scale')).toBeInTheDocument();
  expect(message()).toBeEmptyDOMElement();
});

it('says what went wrong when a connection fails, until the next try', async () => {
  scale.gatt.connect.mockRejectedValueOnce(new DOMException('gone', 'NetworkError'));
  await press('Connect scale');
  expect(message()).toHaveTextContent(
    'Couldn’t connect. Make sure your scale is on and isn’t connected to another app.',
  );
  await press('Connect scale');
  expect(control(ON)).toBeInTheDocument();
  expect(message()).toBeEmptyDOMElement();
});

it('tells no Bluetooth apart from a closed list', async () => {
  scale.requestDevice.mockRejectedValueOnce(new DOMException('no adapter', 'NotFoundError'));
  scale.getAvailability.mockResolvedValueOnce(false);
  await press('Connect scale');
  expect(message()).toHaveTextContent(/^Bluetooth isn’t available/);
});

it('names the connected scale, shows its weight, and disconnects from its menu', async () => {
  await press('Connect scale');
  act(() => scale.send(12.3));
  expect(screen.getByText('12.3 g')).toBeInTheDocument();

  await press(ON);
  await userEvent.click(screen.getByRole('menuitem', { name: 'Disconnect' }));
  expect(scale.gatt.connected).toBe(false);
  // The same button throughout, so the keyboard keeps its place.
  expect(control('Connect scale')).toHaveFocus();
  expect(screen.queryByText('12.3 g')).not.toBeInTheDocument();
  expect(message()).toBeEmptyDOMElement();
});

it('offers to reconnect a scale that drops out, without the list', async () => {
  await press('Connect scale');
  await press(ON);
  act(() => scale.drop());
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(message()).toHaveTextContent('The scale disconnected.');

  await press('Reconnect scale');
  expect(scale.requestDevice).toHaveBeenCalledOnce();
  expect(control(ON)).toBeInTheDocument();
  // Open when the scale was lost; it must not be open again now.
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});
