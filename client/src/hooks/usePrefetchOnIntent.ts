import { useEffect, useRef, type PointerEvent } from 'react';

// Long enough that a pointer passing over a list, or a list scrolling under a still pointer, loads nothing.
export const HOVER_INTENT_MS = 100;

// Handlers that call `load` once a click looks likely: a pointer resting on the target, a press, or
// focus. One timer per hook, so a page can share it across rows: only one is under the pointer at a time.
export function usePrefetchOnIntent() {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (load: () => void) => ({
    onPointerEnter: (e: PointerEvent) => {
      // A touch has no hover: its press comes through onPointerDown.
      if (e.pointerType === 'touch') return;
      clearTimeout(timer.current);
      timer.current = setTimeout(load, HOVER_INTENT_MS);
    },
    onPointerLeave: () => clearTimeout(timer.current),
    onPointerDown: load,
    onFocus: load,
  });
}
