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
