import {
  useEffect,
  useId,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { Link, matchPath, useLocation } from 'react-router-dom';
import { Menu } from '@base-ui/react/menu';
import { AnimatePresence, type Transition, type Variants } from 'motion/react';
import * as m from 'motion/react-m';
import { Check, Palette } from 'lucide-react';
import { EASE_OUT_QUINT, motionReady } from '../lib/motion';
import { FINISHES, useTheme } from '../lib/theme';
import { THEMES } from '../components/Appearance';
import MenuToggle from '../components/MenuToggle';
import * as NavIcons from '../components/NavIcons';
import type { NavLinkDef, navFor } from './navLinks';

// After animate-ui's Base UI menubar: the panel grows from the button, rows arrive in turn, and one highlight glides between them.
const ROW: Variants = {
  closed: { opacity: 0, x: 8, filter: 'blur(4px)' },
  open: {
    opacity: 1,
    x: 0,
    filter: 'blur(0px)',
    transition: { duration: 0.3, ease: [0.215, 0.61, 0.355, 1] },
  },
};
const GLIDE: Transition = { type: 'spring', stiffness: 500, damping: 40 };
const POP_OUT = { opacity: 0, scale: 0.9, transition: { duration: 0.22, ease: EASE_OUT_QUINT } };

// The phone layout the menu lives in. Keep with $mobile-max in styles/app/_breakpoints.scss.
const PHONE_LAYOUT = '(max-width: 860px)';

// 33ms apart; a long menu closes the gaps so its last row isn't kept waiting.
function popupVariants(rows: number): Variants {
  return {
    closed: { opacity: 0, scale: 0.9 },
    open: {
      opacity: 1,
      scale: 1,
      transition: {
        duration: 0.22,
        ease: EASE_OUT_QUINT,
        opacity: { duration: 0.1 },
        staggerChildren: 0.033 * Math.min(1, Math.sqrt(10 / rows)),
      },
    },
  };
}

function Popup({
  open,
  rows,
  label,
  sideOffset,
  anchor,
  children,
}: {
  open: boolean;
  rows: number;
  label: string;
  sideOffset: number;
  // The trigger when left out.
  anchor?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  return (
    <AnimatePresence>
      {open ? (
        // Kept mounted so AnimatePresence, not Base UI, decides when it leaves.
        <Menu.Portal keepMounted>
          <Menu.Positioner
            side="bottom"
            align="end"
            sideOffset={sideOffset}
            anchor={anchor}
            collisionPadding={12}
            className="top-menu-positioner"
          >
            <Menu.Popup
              aria-label={label}
              render={
                <m.div
                  className="top-menu"
                  variants={popupVariants(rows)}
                  // Without the engine nothing animates in, so it MUST start visible.
                  initial={motionReady() ? 'closed' : false}
                  animate="open"
                  // An object, not a label, so the rows don't play their entrance backwards.
                  exit={POP_OUT}
                />
              }
            >
              {/* Scrolls inside the card's padding, so a scrollbar stays clear of its rounded corners. */}
              <div className="top-menu-scroll">{children}</div>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      ) : null}
    </AnimatePresence>
  );
}

function Highlight({ layoutId }: { layoutId: string }) {
  return (
    <m.span
      className="top-menu-highlight"
      layoutId={layoutId}
      transition={GLIDE}
      aria-hidden="true"
    />
  );
}

function GroupLabel({ children }: { children: ReactNode }) {
  return (
    <Menu.GroupLabel render={<m.div className="top-menu-group" variants={ROW} />}>
      {children}
    </Menu.GroupLabel>
  );
}

function AppearanceMenu({ glide }: { glide: string }) {
  const { pref, setPref, finish, setFinish } = useTheme();
  const [open, setOpen] = useState(false);
  const sub = `${glide}-appearance`;
  return (
    <Menu.SubmenuRoot open={open} onOpenChange={setOpen}>
      {/* Opened by a press, mouse included: in hover mode Base UI ignores mouse presses, and holds off hover while the menu arrives. */}
      <Menu.SubmenuTrigger
        openOnHover={false}
        render={(props, { highlighted }) => (
          <div {...props} className="top-menu-item">
            {highlighted ? <Highlight layoutId={glide} /> : null}
            <m.span className="top-menu-row" variants={ROW}>
              <Palette className="nav-icon" aria-hidden="true" />
              <span className="top-menu-label">Appearance</span>
              <span className="top-menu-swatch" aria-hidden="true" />
            </m.span>
          </div>
        )}
      />
      <Popup
        open={open}
        rows={THEMES.length + FINISHES.length + 1}
        label="Appearance"
        sideOffset={4}
      >
        <Menu.Group>
          <GroupLabel>Theme</GroupLabel>
          <Menu.RadioGroup
            value={pref}
            onValueChange={(value) => {
              const theme = THEMES.find((t) => t.value === value);
              if (theme) setPref(theme.value);
            }}
          >
            {THEMES.map((t) => (
              <Menu.RadioItem
                key={t.value}
                value={t.value}
                render={(props, { highlighted, checked }) => (
                  <div {...props} className="top-menu-item">
                    {highlighted ? <Highlight layoutId={sub} /> : null}
                    <m.span className="top-menu-row" variants={ROW}>
                      <t.icon className="nav-icon" aria-hidden="true" />
                      <span className="top-menu-label">{t.title}</span>
                      {checked ? <Check className="top-menu-check" aria-hidden="true" /> : null}
                    </m.span>
                  </div>
                )}
              />
            ))}
          </Menu.RadioGroup>
        </Menu.Group>
        <Menu.Group>
          <GroupLabel>Colour</GroupLabel>
          <Menu.RadioGroup
            value={finish}
            onValueChange={(value) => {
              const picked = FINISHES.find((f) => f.value === value);
              if (picked) setFinish(picked.value);
            }}
          >
            {FINISHES.map((f) => (
              <Menu.RadioItem
                key={f.value}
                value={f.value}
                render={(props, { highlighted, checked }) => (
                  <div {...props} className="top-menu-item">
                    {highlighted ? <Highlight layoutId={sub} /> : null}
                    <m.span className="top-menu-row" variants={ROW}>
                      <span
                        className="top-menu-finish"
                        style={
                          { '--swatch-body': f.body, '--swatch-wood': f.wood } as CSSProperties
                        }
                        aria-hidden="true"
                      />
                      <span className="top-menu-label">{f.label}</span>
                      {checked ? <Check className="top-menu-check" aria-hidden="true" /> : null}
                    </m.span>
                  </div>
                )}
              />
            ))}
          </Menu.RadioGroup>
        </Menu.Group>
      </Popup>
    </Menu.SubmenuRoot>
  );
}

// One destination; the current page is tinted and dotted.
function NavItem({ link, layoutId }: { link: NavLinkDef; layoutId: string }) {
  const { pathname } = useLocation();
  const active = matchPath({ path: link.to, end: link.end ?? false }, pathname) != null;
  return (
    <Menu.LinkItem
      closeOnClick
      render={(props, { highlighted }) => (
        <Link
          {...props}
          to={link.to}
          className="top-menu-item"
          data-active={active || undefined}
          aria-current={active ? 'page' : undefined}
        >
          {highlighted ? <Highlight layoutId={layoutId} /> : null}
          <m.span className="top-menu-row" variants={ROW}>
            <link.icon className="nav-icon" animate={highlighted} />
            <span className="top-menu-label">{link.label}</span>
            {active ? <span className="top-menu-dot" aria-hidden="true" /> : null}
          </m.span>
        </Link>
      )}
    />
  );
}

// The rarely opened About pages, behind one row so the menu fits a phone without scrolling.
function AboutMenu({ links, glide }: { links: NavLinkDef[]; glide: string }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const within = links.some((l) => matchPath({ path: l.to, end: l.end ?? false }, pathname));
  return (
    <Menu.SubmenuRoot open={open} onOpenChange={setOpen}>
      <Menu.SubmenuTrigger
        openOnHover={false}
        render={(props, { highlighted }) => (
          <div {...props} className="top-menu-item" data-active={within || undefined}>
            {highlighted ? <Highlight layoutId={glide} /> : null}
            <m.span className="top-menu-row" variants={ROW}>
              <NavIcons.MessageCircleCode className="nav-icon" animate={highlighted} />
              <span className="top-menu-label">About</span>
              {within ? <span className="top-menu-dot" aria-hidden="true" /> : null}
            </m.span>
          </div>
        )}
      />
      <Popup open={open} rows={links.length} label="About" sideOffset={4}>
        {links.map((l) => (
          <NavItem key={l.to} link={l} layoutId={`${glide}-about`} />
        ))}
      </Popup>
    </Menu.SubmenuRoot>
  );
}

// The phone's nav in a browser tab. Installed, the app keeps the tab bar instead (see Shell).
// Hung from the top bar, not the button, so it opens below the bar's edge.
export default function TopMenu({
  groups,
  header,
}: {
  groups: ReturnType<typeof navFor>;
  header: RefObject<HTMLElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const glide = useId();
  // Past the breakpoint the top bar hides, and the menu would float where it was.
  useEffect(() => {
    if (!open) return;
    const layout = window.matchMedia?.(PHONE_LAYOUT);
    if (!layout) return;
    const onChange = () => {
      if (!layout.matches) setOpen(false);
    };
    layout.addEventListener('change', onChange);
    return () => layout.removeEventListener('change', onChange);
  }, [open]);
  const sections = groups.filter((g) => g.section !== 'About');
  const about = groups.find((g) => g.section === 'About')?.links ?? [];
  const links = sections.reduce((n, g) => n + g.links.length, 0);
  // Every link, each section's heading, Appearance, the line and About.
  const rows = links + sections.length + 3;
  return (
    <Menu.Root open={open} onOpenChange={setOpen}>
      <Menu.Trigger
        className="btn btn-ghost btn-icon top-menu-trigger"
        aria-label="Menu"
        title="Menu"
      >
        <MenuToggle open={open} />
      </Menu.Trigger>
      {/* 12px below the bar, as far as the edge it keeps from the screen's side. */}
      <Popup open={open} rows={rows} label="Menu" sideOffset={12} anchor={header}>
        {sections.map((g) => (
          <Menu.Group key={g.section}>
            <GroupLabel>{g.section}</GroupLabel>
            {g.links.map((l) => (
              <NavItem key={l.to} link={l} layoutId={glide} />
            ))}
            {g.section === 'Settings' ? <AppearanceMenu glide={glide} /> : null}
          </Menu.Group>
        ))}
        {about.length > 0 ? (
          <>
            <Menu.Separator render={<m.div className="top-menu-sep" variants={ROW} />} />
            <AboutMenu links={about} glide={glide} />
          </>
        ) : null}
      </Popup>
    </Menu.Root>
  );
}
