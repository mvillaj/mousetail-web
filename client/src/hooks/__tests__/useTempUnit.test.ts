import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useTempUnit } from '../useTempUnit';

const auth: { user: { tempUnit: string } | null } = { user: null };
vi.mock('../../lib/auth', () => ({ useAuth: () => auth }));

it('is the account’s unit, and °F when signed out', () => {
  expect(renderHook(useTempUnit).result.current).toBe('F');
  auth.user = { tempUnit: 'C' };
  expect(renderHook(useTempUnit).result.current).toBe('C');
});
