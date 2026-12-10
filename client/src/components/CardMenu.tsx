import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ellipsis, type LucideIcon } from 'lucide-react';

// An item runs an action, or is a link so it can open in a new tab.
export type CardMenuItem = { label: string; icon?: LucideIcon; danger?: boolean } & (
  { onSelect: () => void } | { to: string; state?: unknown }
);

// Arrow keys move through it; Escape or an outside click closes it and returns focus to the button.
export default function CardMenu({ label, items }: { label: string; items: CardMenuItem[] }) {
  const [open, setOpen] = useState(false);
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
        className="btn btn-ghost btn-icon"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <Ellipsis aria-hidden="true" />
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
