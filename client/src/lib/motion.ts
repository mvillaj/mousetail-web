// Anything that needs the engine checks `motionReady()`. MUST NOT statically import `motion`: the engine stays in its own chunk.
export function loadMotionFeatures() {
  return import('./motionFeatures').then(
    (engine) => {
      document.documentElement.dataset.motion = 'ready';
      return engine.default;
    },
    (error: unknown) => {
      console.warn('Animations are off: the motion engine did not load.', error);
      // Never resolves: LazyMotion keeps waiting, and the fallbacks stay.
      return new Promise<never>(() => {});
    },
  );
}

// Whether the engine is in, so animations will actually run.
export const motionReady = () => document.documentElement.dataset.motion === 'ready';

// The house ease for things arriving: quick, then a long settle.
export const EASE_OUT_QUINT = [0.22, 1, 0.36, 1] as const;

// The --ease-out and --motion-* tokens in styles/app/_tokens.scss, for Motion, in seconds. They MUST match.
export const EASE_OUT = [0.16, 1, 0.3, 1] as const;
export const MOTION = { popover: 0.12, enter: 0.18, exit: 0.12 } as const;

// Spread onto an `m` element inside AnimatePresence.
export const popoverFade = () =>
  ({
    // Without the engine nothing animates in, so it MUST start visible.
    initial: motionReady() ? { opacity: 0 } : false,
    animate: { opacity: 1 },
    exit: { opacity: 0 },
    transition: { duration: MOTION.popover, ease: EASE_OUT },
  }) as const;
