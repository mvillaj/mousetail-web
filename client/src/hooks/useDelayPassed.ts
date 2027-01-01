import { useEffect, useState } from 'react';

// Most loads finish inside this, so they never flash a loading state.
export const LOADING_DELAY_MS = 250;

// False until `ms` after the component mounts, or after `running` turns true, then true for good.
export function useDelayPassed(ms = LOADING_DELAY_MS, running = true): boolean {
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => setPassed(true), ms);
    return () => clearTimeout(t);
  }, [ms, running]);
  return passed;
}

// The page placeholders on screen right now, and the wait each page's are in, by path.
const shownFor = new Map<string, number>();
const waitFor = new Map<string, { since: number; members: number }>();

const add = (path: string, by: number) => {
  const count = (shownFor.get(path) ?? 0) + by;
  if (count > 0) shownFor.set(path, count);
  else shownFor.delete(path);
};

// Like useDelayPassed, but one load from start to finish for the page it mounts on. The app's
// loading screen hands over to the page's code-loading placeholder, then to the page's own, each in
// one commit: a fresh delay would blank the screen between them. So a placeholder for the same page
// shows at once if one is on screen, or finishes the wait of one still waiting. With `handOver`
// false it waits on its own, and nothing takes over from it.
export function usePlaceholderDelay(handOver = true): boolean {
  // The page it mounted on: the address moves on before a slow page replaces this one.
  const [path] = useState(() => (handOver ? window.location.pathname : null));
  // Read while rendering, before the commit that unmounts the placeholder being taken over from.
  const [handedOver] = useState(() => path != null && (shownFor.get(path) ?? 0) > 0);
  const [joined] = useState(() => (path == null ? undefined : waitFor.get(path)));
  const [passed, setPassed] = useState(handedOver);
  useEffect(() => {
    if (passed) return;
    const since = joined?.since ?? performance.now();
    let mine: { since: number; members: number } | null = null;
    if (path != null) {
      mine = waitFor.get(path) ?? { since, members: 0 };
      waitFor.set(path, mine);
      mine.members += 1;
    }
    // Once its delay is up it leaves the wait, so a later load of the page starts a fresh one.
    const leave = () => {
      if (!mine || path == null) return;
      mine.members -= 1;
      if (mine.members === 0 && waitFor.get(path) === mine) waitFor.delete(path);
      mine = null;
    };
    const t = setTimeout(
      () => {
        leave();
        setPassed(true);
      },
      Math.max(0, LOADING_DELAY_MS - (performance.now() - since)),
    );
    return () => {
      clearTimeout(t);
      leave();
    };
  }, [path, joined, passed]);
  return passed;
}

// For a component that draws a page's placeholders once the delay is up, or at once when
// `immediate`. While they are on screen another placeholder for the same page can take over at once;
// `drawn` false says nothing is on screen to take over from yet.
export function usePlaceholderShown({
  handOver = true,
  immediate = false,
  drawn = true,
} = {}): boolean {
  const [path] = useState(() => (handOver ? window.location.pathname : null));
  const shown = usePlaceholderDelay(handOver) || immediate;
  const onScreen = shown && drawn;
  useEffect(() => {
    if (!onScreen || path == null) return;
    add(path, 1);
    return () => add(path, -1);
  }, [onScreen, path]);
  return shown;
}
