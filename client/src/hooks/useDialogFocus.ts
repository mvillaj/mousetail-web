import { useEffect, useRef, useState } from 'react';

const TABBABLE = 'a[href], button, input, select, textarea, summary, [tabindex]';

function tabStops(dialog: HTMLElement) {
  return Array.from(dialog.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(':disabled') &&
      !el.closest('[inert]') &&
      // Missing before Safari 17.4.
      (el.checkVisibility?.({ visibilityProperty: true }) ?? true),
  );
}

// Moves focus into a dialog, keeps Tab inside it, and gives focus back once `open` is false or it unmounts.
// The dialog MUST take the returned ref and `tabIndex={-1}`.
export function useDialogFocus<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null);
  // Read while rendering: by the first effect, an autoFocus field inside has already taken focus.
  const [opener] = useState(() => document.activeElement);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    function giveBack() {
      const active = document.activeElement;
      // Focus already moved elsewhere on purpose stays there.
      const free = !active || active === document.body || dialog?.contains(active);
      if (free && opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    }

    if (!open) {
      giveBack();
      return;
    }

    // The dialog itself, not its first control: its name is announced, and no phone keyboard opens.
    if (!dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Tab' || e.defaultPrevented || !dialog) return;
      const stops = tabStops(dialog);
      const active = document.activeElement;
      const edge = e.shiftKey ? stops[0] : stops.at(-1);
      // Focus falls to the page when the focused control is removed or disabled, so that wraps too.
      const wraps =
        !edge || active === edge || !dialog.contains(active) || (e.shiftKey && active === dialog);
      if (!wraps) return;
      e.preventDefault();
      ((e.shiftKey ? stops.at(-1) : stops[0]) ?? dialog).focus();
    }

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      // Still on the page means it is closing, handled above, or StrictMode is re-running the effect.
      if (!dialog.isConnected) giveBack();
    };
  }, [open, opener]);

  return ref;
}
