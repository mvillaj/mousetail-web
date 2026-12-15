import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  AnimatePresence,
  useInstantLayoutTransition,
  useIsPresent,
  useReducedMotion,
  type Transition,
  type Variants,
} from 'motion/react';
import * as m from 'motion/react-m';
import { useHeight } from '../hooks/useHeight';

export interface Tab<T extends string> {
  value: T;
  label: string;
  // A count beside the label, for tabs that hold a list.
  count?: number;
  content: ReactNode;
}

// After animate-ui's tabs. With reduced motion, pill and height jump and panels only fade.
const PILL: Transition = { type: 'spring', stiffness: 300, damping: 30 };
const HEIGHT: Transition = { duration: 0.45, ease: [0.4, 0, 0.1, 1] };

const panel = (reduce: boolean): Variants => ({
  enter: (dir: number) => ({ opacity: 0, filter: 'blur(5px)', x: reduce ? 0 : dir * 12 }),
  shown: {
    opacity: 1,
    filter: 'blur(0px)',
    x: 0,
    transition: { duration: reduce ? 0.2 : 0.3, ease: [0.25, 0.1, 0.35, 1] },
    transitionEnd: { filter: 'none' },
  },
  leave: (dir: number) => ({
    opacity: 0,
    filter: 'blur(5px)',
    x: reduce ? 0 : dir * -12,
    transition: { duration: 0.15, ease: [0, 0, 0.58, 1] },
  }),
});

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
  const reduce = useReducedMotion() ?? false;
  // A leaving page is lifted while the window scrolls to the top, which reads to Motion as the pill moving by the scroll.
  // Even an instant layout transition paints one frame at the old scroll, so the leaving render MUST skip layout animation.
  const instantLayout = useInstantLayoutTransition();
  if (!useIsPresent()) instantLayout();
  const [value, setValue] = useState<T>(defaultValue ?? tabs[0].value);
  // Which way the panels slide: toward the side the new tab is on.
  const [dir, setDir] = useState(1);
  const buttons = useRef(new Map<T, HTMLButtonElement>());
  const [inner, height] = useHeight();

  const index = Math.max(
    0,
    tabs.findIndex((t) => t.value === value),
  );
  const active = tabs[index];

  function choose(next: T) {
    const to = tabs.findIndex((t) => t.value === next);
    if (to === index) return;
    setDir(to > index ? 1 : -1);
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
          <AnimatePresence mode="wait" initial={false} custom={dir}>
            <m.div
              key={active.value}
              role="tabpanel"
              id={panelId(active.value)}
              aria-labelledby={tabId(active.value)}
              tabIndex={0}
              className="tabs-panel"
              custom={dir}
              variants={panel(reduce)}
              initial="enter"
              animate="shown"
              exit="leave"
            >
              {active.content}
            </m.div>
          </AnimatePresence>
        </div>
      </m.div>
    </div>
  );
}
