import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import ProfileDrift from '../ProfileDrift';

it('shows each change from the last sync to what Fellow has now', () => {
  render(
    <ProfileDrift
      changes={[
        { label: 'Temperature', was: '199 °F', now: '203 °F' },
        { label: 'Infusion', was: '25 s at 9 bar', now: '25 s at 8 bar' },
      ]}
    />,
  );

  expect(screen.getByRole('columnheader', { name: 'At last sync' })).toBeInTheDocument();
  expect(screen.getByRole('columnheader', { name: 'In Fellow now' })).toBeInTheDocument();
  const row = screen.getByRole('row', { name: /Temperature/ });
  expect(within(row).getByRole('cell', { name: '199 °F' })).toBeInTheDocument();
  expect(within(row).getByRole('cell', { name: '203 °F' })).toBeInTheDocument();
  expect(screen.getAllByRole('row')).toHaveLength(3);
});
