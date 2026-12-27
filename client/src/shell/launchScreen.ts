// The launch screen vite.config.ts writes into index.html. Its CSS lifts it away once the first page
// has content. Dropping it after that exit keeps a later load, such as another page's placeholders,
// from bringing it back.
// How long the mark stays up, from the start of the load, before it may go. A quick load
// would otherwise take it away before it has been seen.
const LAUNCH_MIN_MS = 1500;
// How long it waits for the first page before going regardless.
const LAUNCH_HOLD_MAX_MS = 4000;
// How often it looks for the end of the exit, should the browser not report it.
const LAUNCH_CHECK_MS = 250;

export function releaseLaunchScreen(launch: HTMLElement | null) {
  if (!launch) return;
  // Outside the installed app it never shows. Without :has() its CSS can never hide it, so it would
  // cover the app.
  if (!('standalone' in document.documentElement.dataset) || !CSS.supports('selector(:has(*))')) {
    launch.remove();
    return;
  }
  // The exit waits on this as well as on the page. The entrance starts at first paint, not at the start
  // of the load, so on a slow launch it can outlast the minimum.
  const entrance = Promise.allSettled(
    launch.getAnimations({ subtree: true }).map((animation) => animation.finished),
  );
  const hold = setTimeout(
    () => {
      void entrance.then(() => {
        launch.dataset.held = '';
      });
    },
    Math.max(0, LAUNCH_MIN_MS - performance.now()),
  );
  // A slow page is better watched in its placeholders than behind the logo.
  const giveUp = setTimeout(() => {
    launch.dataset.done = '';
  }, LAUNCH_HOLD_MAX_MS);
  // In case a browser never reports the end: left in place, it would come back over the placeholders
  // of every page that loads slowly.
  const check = setInterval(removeOnceHidden, LAUNCH_CHECK_MS);
  const onEnd = (event: Event) => {
    if (event.target === launch) removeOnceHidden();
  };
  launch.addEventListener('transitionend', onEnd);

  // Hidden only once the exit has finished, whichever of its transitions reports it.
  function removeOnceHidden() {
    if (!launch || getComputedStyle(launch).visibility !== 'hidden') return;
    clearTimeout(giveUp);
    clearTimeout(hold);
    clearInterval(check);
    launch.removeEventListener('transitionend', onEnd);
    launch.remove();
  }
}
