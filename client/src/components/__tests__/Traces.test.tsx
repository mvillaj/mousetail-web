import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import Traces, { type Trace } from '../Traces';

const trace = (label: string, top: number): Trace => ({
  label,
  unit: '',
  summary: '',
  colour: 'red',
  points: [
    { t: 0, v: 0 },
    { t: 10, v: top },
  ],
});

it.each([
  { weight: 36, flow: 1.8, left: '10203040', right: '0.511.52' },
  { weight: 44, flow: 2.6, left: '15304560', right: '1234' },
  // A jug of water on a connected scale.
  { weight: 600, flow: 9, left: '200400600800', right: '5101520' },
])('holds $weight g and $flow g/s on round steps that share lines', (c) => {
  const { container } = render(
    <Traces
      traces={[trace('Weight', c.weight), trace('Flow', c.flow)]}
      spanS={10}
      at={null}
      onPoint={vi.fn()}
    />,
  );
  const axis = (side: string) => container.querySelector(`[data-side="${side}"]`);
  expect(axis('left')).toHaveTextContent(c.left);
  expect(axis('right')).toHaveTextContent(c.right);
  expect(container.querySelectorAll('.trace-grid')).toHaveLength(4);
});
