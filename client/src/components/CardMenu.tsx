import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Ellipsis, type LucideIcon } from 'lucide-react';

// An item runs an action, or is a link so it can open in a new tab.
export type CardMenuItem = { label: string; icon?: LucideIcon; danger?: boolean } & (
  { onSelect: () => void } | { to: string; state?: unknown }
);

interface CardMenuTrigger {
  className: string;
  content: ReactNode;
  // Runs in place of opening the menu, so one button keeps focus when what it does changes.
  onPress?: () => void;
}

// Arrow keys move through it; Escape or an outside click closes it and returns focus to the button.
export default function CardMenu({
  label,
  items,
  trigger,
}: {
  label: string;
  items: CardMenuItem[];
  // The button's own look, in place of the ⋯.
  trigger?: CardMenuTrigger;
}) {
  const [open, setOpen] = useState(false);
  const onPress = trigger?.onPress;
  // The menu went away while open. It MUST NOT be open when it comes back.
  if (open && onPress) setOpen(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  const itemEls = () =>
    Array.from(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

  useEffect(() => {
    if (!open) return;
    itemEls()[0]?.focus();
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  function close() {
    setOpen(false);
    button.current?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const els = itemEls();
    const at = els.findIndex((el) => el === document.activeElement);
    const go = (i: number) => els[(i + els.length) % els.length]?.focus();
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      go(at + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      go(at - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      go(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      go(els.length - 1);
    } else if (e.key === 'Tab') {
      setOpen(false);
    } else if (e.key === ' ' && document.activeElement instanceof HTMLAnchorElement) {
      // Links ignore Space, which a menu item answers to; without this it scrolls the page.
      e.preventDefault();
      document.activeElement.click();
    }
  }

  return (
    <div className="card-menu" ref={root}>
      <button
        ref={button}
        type="button"
        className={trigger?.className ?? 'btn btn-ghost btn-icon'}
        aria-label={label}
        aria-haspopup={onPress ? undefined : 'menu'}
        aria-expanded={onPress ? undefined : open}
        aria-controls={open ? menuId : undefined}
        onClick={onPress ?? (() => setOpen((o) => !o))}
      >
        {trigger?.content ?? <Ellipsis aria-hidden="true" />}
      </button>
      {open ? (
        <div
          className="card-menu-list"
          role="menu"
          id={menuId}
          aria-label={label}
          onKeyDown={onKeyDown}
        >
          {items.map((item) =>
            'to' in item ? (
              <Link
                key={item.label}
                to={item.to}
                state={item.state}
                role="menuitem"
                tabIndex={-1}
                className={item.danger ? 'danger' : undefined}
                onClick={close}
              >
                {item.icon ? <item.icon aria-hidden="true" /> : null}
                {item.label}
              </Link>
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={item.danger ? 'danger' : undefined}
                onClick={() => {
                  close();
                  item.onSelect();
                }}
              >
                {item.icon ? <item.icon aria-hidden="true" /> : null}
                {item.label}
              </button>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}
