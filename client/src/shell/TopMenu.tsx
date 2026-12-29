import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { Link, matchPath, useLocation } from 'react-router-dom';
import { Menu } from '@base-ui/react/menu';
import { mergeProps } from '@base-ui/react/merge-props';
import { AnimatePresence, useReducedMotion, type Transition } from 'motion/react';
import * as m from 'motion/react-m';
import { Check, Palette, RefreshCw } from 'lucide-react';
import { updateNow } from '../lib/appUpdate';
import { EASE_OUT, MOTION, motionReady, popoverFade } from '../lib/motion';
import { FINISHES, useTheme } from '../lib/theme';
import { useGoing } from '../hooks/useGoing';
import { PHONE_LAYOUT } from '../hooks/useMediaQuery';
import { useOpenUntilNavigation } from '../hooks/useOpenUntilNavigation';
import { useUpdateReady } from '../hooks/useUpdateReady';
import { THEMES } from '../components/Appearance';
import MenuToggle from '../components/MenuToggle';
import * as NavIcons from '../components/NavIcons';
import UnreadMark from '../components/UnreadMark';
import { opensHere, type NavLinkDef, type WhatsNewEntry, type navFor } from './navLinks';

// After animate-ui's Base UI menubar: one highlight glides between the rows.
const GLIDE: Transition = { type: 'spring', stiffness: 500, damping: 40 };

// The main menu drops out of its button, from the origin set on .top-menu.
const TUCKED = { opacity: 0, scale: 0.97, y: -6 };
const menuDrop = () =>
  ({
    // Without the engine nothing animates in, so it MUST start visible.
    initial: motionReady() ? TUCKED : false,
    animate: { opacity: 1, scale: 1, y: 0 },
    exit: { ...TUCKED, transition: { duration: MOTION.exit, ease: EASE_OUT } },
    // Plain ease-out: EASE_OUT has the drop over by the second frame.
    transition: { duration: MOTION.enter, ease: 'easeOut' },
  }) as const;

function Popup({
  open,
  label,
  sideOffset,
  anchor,
  drops = false,
  children,
}: {
  open: boolean;
  label: string;
  sideOffset: number;
  // The trigger when left out.
  anchor?: RefObject<HTMLElement | null>;
  // Submenus only fade: they can open upwards, and the menu they belong to is already there.
  drops?: boolean;
  children: ReactNode;
}) {
  const reduce = useReducedMotion() ?? false;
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
                <m.div className="top-menu" {...(drops && !reduce ? menuDrop() : popoverFade())} />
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
  return <Menu.GroupLabel className="top-menu-group">{children}</Menu.GroupLabel>;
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
            <span className="top-menu-row">
              <Palette className="nav-icon" aria-hidden="true" />
              <span className="top-menu-label">Appearance</span>
              <span className="top-menu-swatch" aria-hidden="true" />
            </span>
          </div>
        )}
      />
      <Popup open={open} label="Appearance" sideOffset={4}>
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
                    <span className="top-menu-row">
                      <t.icon className="nav-icon" aria-hidden="true" />
                      <span className="top-menu-label">{t.title}</span>
                      {checked ? <Check className="top-menu-check" aria-hidden="true" /> : null}
                    </span>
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
                    <span className="top-menu-row">
                      <span
                        className="top-menu-finish"
                        style={
                          { '--swatch-body': f.body, '--swatch-wood': f.wood } as CSSProperties
                        }
                        aria-hidden="true"
                      />
                      <span className="top-menu-label">{f.label}</span>
                      {checked ? <Check className="top-menu-check" aria-hidden="true" /> : null}
                    </span>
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

// What the menu knows of where you are: the page it opened on, and the link tapped until its page arrives.
// Passed down, not read from the router: a closing menu keeps its last props, so no other row lights up as it goes.
interface Whereabouts {
  pathname: string;
  going: string | null;
  go: (to: string) => void;
}

const LOG_SHOT: NavLinkDef = { to: '/log', label: 'Log a shot', icon: NavIcons.Coffee, show: true };

// One destination; the current page is tinted and dotted.
function NavItem({
  link,
  quick = false,
  layoutId,
  where,
}: {
  link: NavLinkDef;
  // The shortcut at the top: a larger row, its icon in a disc and an arrow after it.
  quick?: boolean;
  layoutId: string;
  where: Whereabouts;
}) {
  const active = matchPath({ path: link.to, end: link.end ?? false }, where.pathname) != null;
  return (
    <Menu.LinkItem
      render={(props, { highlighted }) => (
        <Link
          {...props}
          to={link.to}
          className={`top-menu-item${quick ? ' top-menu-quick' : ''}`}
          data-active={active || undefined}
          data-going={where.going === link.to || undefined}
          aria-current={active ? 'page' : undefined}
          onClick={(e) => {
            props.onClick?.(e);
            if (!opensHere(e)) return;
            // Already on its way: a second entry would need a second Back.
            if (where.going === link.to) e.preventDefault();
            else where.go(link.to);
          }}
        >
          {highlighted ? <Highlight layoutId={layoutId} /> : null}
          <span className="top-menu-row">
            {quick ? (
              <span className="top-menu-disc">
                <link.icon className="nav-icon" animate={highlighted} />
              </span>
            ) : (
              <link.icon className="nav-icon" animate={highlighted} />
            )}
            <span className="top-menu-label">{link.label}</span>
            {active ? (
              <span className="top-menu-dot" aria-hidden="true" />
            ) : quick ? (
              <NavIcons.ArrowRight className="top-menu-arrow" animate={highlighted} />
            ) : null}
          </span>
        </Link>
      )}
    />
  );
}

function WhatsNewItem({ layoutId, whatsNew }: { layoutId: string; whatsNew: WhatsNewEntry }) {
  return (
    <Menu.Item
      render={(props, { highlighted }) => (
        // The menu's own click runs first, the rightmost: it closes the menu, and takes focus as it does.
        <div {...mergeProps<'div'>({ onClick: whatsNew.open }, props)} className="top-menu-item">
          {highlighted ? <Highlight layoutId={layoutId} /> : null}
          <span className="top-menu-row">
            <UnreadMark unread={whatsNew.unseen}>
              <NavIcons.Megaphone className="nav-icon" animate={highlighted} />
            </UnreadMark>
            <span className="top-menu-label">What’s new</span>
          </span>
        </div>
      )}
    />
  );
}

// The rarely opened About pages, behind one row so the menu fits a phone without scrolling.
function AboutMenu({
  links,
  glide,
  where,
  whatsNew,
}: {
  links: NavLinkDef[];
  glide: string;
  where: Whereabouts;
  whatsNew?: WhatsNewEntry;
}) {
  const [open, setOpen] = useOpenUntilNavigation();
  const within = links.some((l) => matchPath({ path: l.to, end: l.end ?? false }, where.pathname));
  return (
    <Menu.SubmenuRoot open={open} onOpenChange={setOpen}>
      <Menu.SubmenuTrigger
        openOnHover={false}
        render={(props, { highlighted }) => (
          <div {...props} className="top-menu-item" data-active={within || undefined}>
            {highlighted ? <Highlight layoutId={glide} /> : null}
            <span className="top-menu-row">
              <UnreadMark unread={whatsNew?.unseen ?? false}>
                <NavIcons.MessageCircleCode className="nav-icon" animate={highlighted} />
              </UnreadMark>
              <span className="top-menu-label">About</span>
              {within ? <span className="top-menu-dot" aria-hidden="true" /> : null}
            </span>
          </div>
        )}
      />
      <Popup open={open} label="About" sideOffset={4}>
        {links.map((l) => (
          <Fragment key={l.to}>
            {l.to === '/changelog' && whatsNew ? (
              <WhatsNewItem layoutId={`${glide}-about`} whatsNew={whatsNew} />
            ) : null}
            <NavItem link={l} layoutId={`${glide}-about`} where={where} />
          </Fragment>
        ))}
      </Popup>
    </Menu.SubmenuRoot>
  );
}

function UpdateItem({ glide }: { glide: string }) {
  return (
    <Menu.Item
      onClick={() => updateNow()}
      render={(props, { highlighted }) => (
        <div {...props} className="top-menu-item">
          {highlighted ? <Highlight layoutId={glide} /> : null}
          <span className="top-menu-row">
            <RefreshCw className="nav-icon" aria-hidden="true" />
            <span className="top-menu-label">Update Mousetail</span>
          </span>
        </div>
      )}
    />
  );
}

function InstallItem({ glide, onInstall }: { glide: string; onInstall: () => void }) {
  return (
    <Menu.Item
      render={(props, { highlighted }) => (
        <div
          {...props}
          className="top-menu-item top-menu-install"
          onClick={(e) => {
            // First: it closes the menu, and takes focus as it does.
            props.onClick?.(e);
            onInstall();
          }}
        >
          {highlighted ? <Highlight layoutId={glide} /> : null}
          <span className="top-menu-row">
            <NavIcons.Smartphone className="nav-icon" animate={highlighted} />
            <span className="top-menu-label">Install Mousetail</span>
          </span>
        </div>
      )}
    />
  );
}

// The phone's nav in a browser tab. Installed, the app keeps the tab bar instead (see Shell).
// Hung from the top bar, not the button, so it opens below the bar's edge.
export default function TopMenu({
  groups,
  header,
  whatsNew,
  onInstall,
}: {
  groups: ReturnType<typeof navFor>;
  header: RefObject<HTMLElement | null>;
  // Left out where there is nothing to announce.
  whatsNew?: WhatsNewEntry;
  // Left out where there is nothing to install.
  onInstall?: () => void;
}) {
  const [open, setOpen] = useOpenUntilNavigation();
  const { pathname } = useLocation();
  const [going, setGoing] = useGoing();
  const where = { pathname, going, go: setGoing };
  const glide = useId();
  const updateReady = useUpdateReady();
  const trigger = useRef<HTMLButtonElement>(null);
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
  }, [open, setOpen]);
  const sections = groups.filter((g) => g.section !== 'About');
  const about = groups.find((g) => g.section === 'About')?.links ?? [];
  return (
    <Menu.Root
      open={open}
      onOpenChange={(next) => {
        setGoing(null);
        setOpen(next);
      }}
    >
      <Menu.Trigger
        ref={trigger}
        className="btn btn-ghost btn-icon top-menu-trigger"
        aria-label={whatsNew?.unseen ? 'Menu, unread' : 'Menu'}
        title="Menu"
      >
        <UnreadMark unread={whatsNew?.unseen ?? false}>
          <MenuToggle open={open} />
        </UnreadMark>
      </Menu.Trigger>
      {/* 12px below the bar, as far as the edge it keeps from the screen's side. */}
      <Popup open={open} label="Menu" sideOffset={12} anchor={header} drops>
        <NavItem link={LOG_SHOT} quick layoutId={glide} where={where} />
        <Menu.Separator className="top-menu-sep" />
        {sections.map((g) => (
          <Menu.Group key={g.section}>
            <GroupLabel>{g.section}</GroupLabel>
            {g.links.map((l) => (
              <NavItem key={l.to} link={l} layoutId={glide} where={where} />
            ))}
            {g.section === 'Settings' ? <AppearanceMenu glide={glide} /> : null}
          </Menu.Group>
        ))}
        {about.length > 0 ? (
          <>
            <Menu.Separator className="top-menu-sep" />
            <AboutMenu
              links={about}
              glide={glide}
              where={where}
              whatsNew={
                whatsNew && {
                  ...whatsNew,
                  // As for Install, below.
                  open: () => {
                    trigger.current?.focus();
                    whatsNew.open();
                  },
                }
              }
            />
          </>
        ) : null}
        {updateReady ? <UpdateItem glide={glide} /> : null}
        {onInstall ? (
          <InstallItem
            glide={glide}
            onInstall={() => {
              // The row leaves with the menu, so the dialog MUST have the button to give focus back to.
              trigger.current?.focus();
              onInstall();
            }}
          />
        ) : null}
      </Popup>
    </Menu.Root>
  );
}
