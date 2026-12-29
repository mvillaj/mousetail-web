import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Link, Route, Routes } from 'react-router-dom';
import { AnimatePresence, LazyMotion, domMax } from 'motion/react';
import * as m from 'motion/react-m';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmDiscard, hasUnsavedWork } from '../../lib/unsaved';
import { useLeaveGuard } from '../useLeaveGuard';

function Page({ active }: { active: boolean }) {
  useLeaveGuard(active, 'Leave without saving?');
  return <Link to="/elsewhere">Away</Link>;
}

const renderPage = (active: boolean) =>
  render(
    <MemoryRouter initialEntries={['/here']}>
      <Routes>
        <Route path="/here" element={<Page active={active} />} />
        <Route path="/elsewhere" element={<p>Elsewhere</p>} />
      </Routes>
    </MemoryRouter>,
  );

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useLeaveGuard', () => {
  it('keeps the page when the person declines to leave', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderPage(true);
    await userEvent.click(screen.getByRole('link', { name: 'Away' }));
    expect(confirm).toHaveBeenCalledWith('Leave without saving?');
    expect(screen.queryByText('Elsewhere')).not.toBeInTheDocument();
  });

  it('follows the link when the person agrees', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPage(true);
    await userEvent.click(screen.getByRole('link', { name: 'Away' }));
    expect(screen.getByText('Elsewhere')).toBeInTheDocument();
  });

  it('asks nothing when there is nothing to lose', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    renderPage(false);
    await userEvent.click(screen.getByRole('link', { name: 'Away' }));
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByText('Elsewhere')).toBeInTheDocument();
  });

  it('does not ask again over a reload the person already agreed to', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderPage(true);
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    confirmDiscard('Update now?');
    expect(unload()).toBe(true);
    confirm.mockReturnValue(true);
    confirmDiscard('Update now?');
    expect(unload()).toBe(false);
    // The answer lasts as long as the page, which here is the whole file.
    confirm.mockReturnValue(false);
    confirmDiscard('Update now?');
  });

  it('asks nothing once its page is leaving', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const tree = (shown: boolean) => (
      <LazyMotion features={domMax}>
        <MemoryRouter>
          <AnimatePresence>
            {shown ? (
              // A long exit, so the page is still on screen while it leaves.
              <m.div key="here" exit={{ opacity: 0, transition: { duration: 10 } }}>
                <Page active />
              </m.div>
            ) : null}
          </AnimatePresence>
        </MemoryRouter>
      </LazyMotion>
    );
    const { rerender } = render(tree(true));
    rerender(tree(false));
    await userEvent.click(screen.getByRole('link', { name: 'Away' }));
    expect(confirm).not.toHaveBeenCalled();
  });

  describe('the browser back and forward buttons', () => {
    // Stands in for the router's own popstate listener, added after the guard's.
    const routerSaw = vi.fn();
    const pop = (idx: number) =>
      window.dispatchEvent(new PopStateEvent('popstate', { state: { idx } }));

    afterEach(() => {
      window.removeEventListener('popstate', routerSaw);
      routerSaw.mockReset();
    });

    const start = (active: boolean) => {
      window.history.replaceState({ idx: 3 }, '');
      renderPage(active);
      window.addEventListener('popstate', routerSaw);
      return vi.spyOn(window.history, 'go').mockImplementation(() => {});
    };

    it('moves back to the page, unseen by the router, when the person declines', () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false);
      const go = start(true);
      pop(2);
      expect(go).toHaveBeenCalledWith(1);
      expect(routerSaw).not.toHaveBeenCalled();
      // The move back is a popstate too, and the router must not see it either.
      pop(3);
      expect(routerSaw).not.toHaveBeenCalled();
    });

    it('works out how far to move back after a forward jump', () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false);
      const go = start(true);
      pop(5);
      expect(go).toHaveBeenCalledWith(-2);
      pop(3);
      expect(routerSaw).not.toHaveBeenCalled();
    });

    it('lets the router through when the person agrees', () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      const go = start(true);
      pop(2);
      expect(go).not.toHaveBeenCalled();
      expect(routerSaw).toHaveBeenCalledTimes(1);
    });

    it('asks nothing when there is nothing to lose', () => {
      const confirm = vi.spyOn(window, 'confirm');
      start(false);
      pop(2);
      expect(confirm).not.toHaveBeenCalled();
      expect(routerSaw).toHaveBeenCalledTimes(1);
    });
  });

  it('asks the browser to confirm a reload or closed tab', () => {
    renderPage(true);
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('counts as unsaved work only while guarding', () => {
    const { unmount } = renderPage(true);
    expect(hasUnsavedWork()).toBe(true);
    unmount();
    expect(hasUnsavedWork()).toBe(false);
  });
});
