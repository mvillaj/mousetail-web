import { useEffect, useRef, useState } from 'react';

const TABBABLE = 'a[href], button, input, select, textarea, summary, [tabindex]';

function tabStops(dialog: HTMLElement) {
  return Array.from(dialog.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(':disabled') &&
      !el.closest('[inert]') &&
      // A radio group is one stop, at its checked radio.
      !el.matches('input[type="radio"]:not(:checked)') &&
      // Missing before Safari 17.4.
      (el.checkVisibility?.({ visibilityProperty: true }) ?? true),
  );
}

// Moves focus into a dialog, keeps Tab inside it, and gives focus back once `open` is false or it unmounts.
// The dialog MUST take the returned ref and `tabIndex={-1}`.
export function useDialogFocus<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null);
  // Read while rendering: by the first effect, an autoFocus field inside has already taken focus.
  const [focusedAtMount] = useState(() => document.activeElement);
  const opener = useRef(focusedAtMount);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    function giveBack() {
      const active = document.activeElement;
      // Focus already moved elsewhere on purpose stays there.
      const free = !active || active === document.body || dialog?.contains(active);
      if (free && opener.current instanceof HTMLElement)
        opener.current.focus({ preventScroll: true });
    }

    if (!open) {
      giveBack();
      return;
    }

    const active = document.activeElement;
    if (!dialog.contains(active)) {
      // Reopened during its exit it never remounts, so this may be a new opener.
      if (active !== document.body) opener.current = active;
      // The dialog itself, not its first control: its name is announced, and no phone keyboard opens.
      dialog.focus({ preventScroll: true });
    }

    function enter(backward: boolean) {
      if (!dialog) return;
      const stops = tabStops(dialog);
      ((backward ? stops.at(-1) : stops[0]) ?? dialog).focus();
    }

    // The direction of a Tab left to the browser, until the key comes up.
    let tabbing: 'forward' | 'backward' | null = null;

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Tab' || e.defaultPrevented || !dialog) return;
      const from = document.activeElement;
      const ahead = e.shiftKey
        ? Node.DOCUMENT_POSITION_PRECEDING
        : Node.DOCUMENT_POSITION_FOLLOWING;
      // Focus falls to the page when the focused control is removed or disabled; Tab brings it back.
      const staysInside =
        dialog.contains(from) &&
        tabStops(dialog).some((el) => from && from.compareDocumentPosition(el) & ahead);
      if (staysInside) {
        tabbing = e.shiftKey ? 'backward' : 'forward';
        return;
      }
      e.preventDefault();
      enter(e.shiftKey);
    }

    // Safari's Tab skips buttons and links by default, so it can leave with stops still ahead.
    function onFocusIn(e: FocusEvent) {
      if (tabbing && e.target instanceof Node && !dialog?.contains(e.target))
        enter(tabbing === 'backward');
    }

    function onKeyUp() {
      tabbing = null;
    }

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('focusin', onFocusIn);
      // Still on the page means it is closing, handled above, or StrictMode is re-running the effect.
      if (!dialog.isConnected) giveBack();
    };
  }, [open]);

  return ref;
}
