import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { expect, it } from 'vitest';
import { useOpenUntilNavigation } from '../useOpenUntilNavigation';

it('closes on any navigation, even to the page already open', () => {
  const { result } = renderHook(
    () => ({ menu: useOpenUntilNavigation(), navigate: useNavigate() }),
    { wrapper: MemoryRouter },
  );
  for (const to of ['/shots', '/shots']) {
    act(() => result.current.menu[1](true));
    expect(result.current.menu[0]).toBe(true);
    act(() => void result.current.navigate(to));
    expect(result.current.menu[0]).toBe(false);
  }
});
