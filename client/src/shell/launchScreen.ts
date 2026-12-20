// The launch screen vite.config.ts writes into index.html. Its CSS wipes it away once `#root` holds
// more than the bare boot ground. Dropping it after that wipe keeps a later bare fallback, such as a
// lazy page loading, from bringing it back.
export function releaseLaunchScreen(launch: HTMLElement | null) {
  if (!launch) return;
  // Outside the installed app it never shows. Without :has() its CSS can never hide it, so it would
  // cover the app.
  if (!('standalone' in document.documentElement.dataset) || !CSS.supports('selector(:has(*))')) {
    launch.remove();
    return;
  }
  const onEnd = (event: Event) => {
    // A transition inside it, or the screen coming back over a bare fallback.
    if (event.target !== launch || document.querySelector('#root .boot')) return;
    launch.removeEventListener('transitionend', onEnd);
    launch.remove();
  };
  launch.addEventListener('transitionend', onEnd);
}
