import { useState, type FocusEvent } from 'react';

// Hovered or keyboard-focused, for an icon that plays then. Keyboard focus only, so a click doesn't hold it.
export function useActive() {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  return [
    hovered || focused,
    {
      onPointerEnter: () => setHovered(true),
      onPointerLeave: () => setHovered(false),
      onFocus: (e: FocusEvent<HTMLElement>) =>
        setFocused(e.currentTarget.matches(':focus-visible')),
      onBlur: () => setFocused(false),
    },
  ] as const;
}
