import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Transition } from 'motion/react';
import * as m from 'motion/react-m';
import { useHeight } from '../hooks/useHeight';
import { EASE_OUT, MOTION } from '../lib/motion';

export interface Tab<T extends string> {
  value: T;
  label: string;
  // A count beside the label, for tabs that hold a list.
  count?: number;
  content: ReactNode;
}

// After animate-ui's tabs. A panel swaps at once and fades in as a page does; with reduced motion, pill and height jump.
const PILL: Transition = { type: 'spring', stiffness: 500, damping: 40 };
const HEIGHT: Transition = { duration: MOTION.enter, ease: EASE_OUT };

export function Tabs<T extends string>({
  label,
  tabs,
  defaultValue,
}: {
  // What the tabs choose between, for screen readers.
  label: string;
  tabs: readonly Tab<T>[];
  defaultValue?: T;
}) {
  const id = useId();
  const [value, setValue] = useState<T>(defaultValue ?? tabs[0].value);
  // The panel the tabs open on is just there; only one that replaces another fades in.
  const [switched, setSwitched] = useState(false);
  const buttons = useRef(new Map<T, HTMLButtonElement>());
  const [inner, height] = useHeight();

  const index = Math.max(
    0,
    tabs.findIndex((t) => t.value === value),
  );
  const active = tabs[index];

  function choose(next: T) {
    if (next === active.value) return;
    setSwitched(true);
    setValue(next);
  }

  // Arrows, Home and End move along the row and choose as they go.
  function onKeyDown(e: KeyboardEvent) {
    const last = tabs.length - 1;
    const to =
      e.key === 'ArrowRight'
        ? (index + 1) % tabs.length
        : e.key === 'ArrowLeft'
          ? (index - 1 + tabs.length) % tabs.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : null;
    if (to == null) return;
    e.preventDefault();
    choose(tabs[to].value);
    buttons.current.get(tabs[to].value)?.focus();
  }

  const tabId = (v: T) => `${id}-tab-${v}`;
  const panelId = (v: T) => `${id}-panel-${v}`;

  return (
    <div className="tabs">
      <div className="tabs-list" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
        {tabs.map((t) => {
          const on = t.value === active.value;
          return (
            <button
              key={t.value}
              ref={(el) => {
                if (el) buttons.current.set(t.value, el);
                else buttons.current.delete(t.value);
              }}
              type="button"
              role="tab"
              id={tabId(t.value)}
              aria-selected={on}
              // Only the chosen tab's panel is on the page to point at.
              aria-controls={on ? panelId(t.value) : undefined}
              tabIndex={on ? 0 : -1}
              // "Drops (1)", not the "Drops1" the bare text would read as.
              aria-label={t.count != null ? `${t.label} (${t.count})` : undefined}
              className={`tabs-tab${on ? ' on' : ''}`}
              onClick={() => choose(t.value)}
            >
              {on ? (
                <m.span
                  className="tabs-pill"
                  layoutId={`${id}-pill`}
                  transition={PILL}
                  aria-hidden="true"
                />
              ) : null}
              <span className="tabs-label">{t.label}</span>
              {t.count != null ? <span className="tabs-count mono">{t.count}</span> : null}
            </button>
          );
        })}
      </div>
      <m.div
        className="tabs-panels"
        initial={false}
        animate={{ height: height ?? 'auto' }}
        transition={HEIGHT}
      >
        <div ref={inner}>
          <div
            key={active.value}
            role="tabpanel"
            id={panelId(active.value)}
            aria-labelledby={tabId(active.value)}
            tabIndex={0}
            className="tabs-panel"
            data-arriving={switched || undefined}
          >
            {active.content}
          </div>
        </div>
      </m.div>
    </div>
  );
}
