import { useEffect, useState, type RefObject } from 'react';

// Titles only reach a pointer; drawn beside the rail since the scrolling nav would clip it. Visual only.
export default function RailLabel({ sidebar }: { sidebar: RefObject<HTMLElement | null> }) {
  const [label, setLabel] = useState<{ text: string; top: number } | null>(null);

  useEffect(() => {
    const el = sidebar.current;
    if (!el) return;
    let on: HTMLElement | null = null;
    const place = () => {
      if (!on) return setLabel(null);
      const row = on.getBoundingClientRect();
      setLabel({
        text: on.title,
        top: row.top + row.height / 2 - el.getBoundingClientRect().top,
      });
    };
    const onFocus = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      // The popover's controls are labelled where they are.
      const named = target.title && !target.closest('.settings-pop');
      on = named && target.matches(':focus-visible') ? target : null;
      place();
    };
    const drop = () => {
      on = null;
      place();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && drop();

    el.addEventListener('focusin', onFocus);
    el.addEventListener('focusout', drop);
    el.addEventListener('keydown', onKey);
    // Scroll doesn't bubble, so catch it on the way down.
    el.addEventListener('scroll', place, { capture: true, passive: true });
    return () => {
      el.removeEventListener('focusin', onFocus);
      el.removeEventListener('focusout', drop);
      el.removeEventListener('keydown', onKey);
      el.removeEventListener('scroll', place, { capture: true });
    };
  }, [sidebar]);

  if (!label) return null;
  return (
    <div className="rail-label" aria-hidden="true" style={{ top: label.top }}>
      {label.text}
    </div>
  );
}
