import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SidebarNav } from '../Sidebar';

describe('SidebarNav', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('eases its fades only after the first two frames, so a reload does not fade the last row', () => {
    const { container } = render(
      <MemoryRouter>
        <SidebarNav groups={[]} rail={false} />
      </MemoryRouter>,
    );
    const frame = container.querySelector('.nav-frame');
    expect(frame).not.toHaveAttribute('data-settled');

    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(frame).not.toHaveAttribute('data-settled');

    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(frame).toHaveAttribute('data-settled');
  });
});
