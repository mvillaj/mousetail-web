import { useId, type ReactNode } from 'react';
import { useReducedMotion, type Transition, type Variants } from 'motion/react';
import * as m from 'motion/react-m';

// Lucide's own paths, animated on `m.*` (LazyMotion strict mode refuses `motion`). Reduced motion gets none: reducedMotion="user" alone snaps turns.
export interface NavIconProps {
  // Play the hover move: the link is hovered or focused.
  animate: boolean;
  className?: string;
}
export type NavIcon = (props: NavIconProps) => ReactNode;

function Svg({ animate, className, children }: NavIconProps & { children: ReactNode }) {
  const reduce = useReducedMotion();
  const play = animate && !reduce;
  return (
    <m.svg
      xmlns="http://www.w3.org/2000/svg"
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      // A wobble may lean a stroke past the box; let it.
      overflow="visible"
      className={className}
      aria-hidden="true"
      data-animating={play || undefined}
      initial={false}
      animate={play ? 'hover' : 'rest'}
    >
      {children}
    </m.svg>
  );
}

const quick: Transition = { duration: 0.45, ease: 'easeInOut' };
const spring: Transition = { type: 'spring', stiffness: 260, damping: 14 };

type Keyframes = Record<string, number[]>;

// Each move starts and ends at rest, so rest is every move's first frame.
function wiggle(hover: Keyframes, transition: Transition = quick): Variants {
  const rest = Object.fromEntries(Object.entries(hover).map(([k, frames]) => [k, frames[0]]));
  return { rest, hover: { ...hover, transition } };
}

// Dashboard: the tiles pop in turn, around the grid.
const tile = (i: number): Variants =>
  wiggle({ scale: [1, 0.7, 1] }, { ...quick, duration: 0.35, delay: i * 0.06 });
export const LayoutGrid: NavIcon = (p) => (
  <Svg {...p}>
    <m.rect variants={tile(0)} width="7" height="7" x="3" y="3" rx="1" />
    <m.rect variants={tile(1)} width="7" height="7" x="14" y="3" rx="1" />
    <m.rect variants={tile(2)} width="7" height="7" x="14" y="14" rx="1" />
    <m.rect variants={tile(3)} width="7" height="7" x="3" y="14" rx="1" />
  </Svg>
);

// Shot log: the button presses, then the hand sweeps a full turn.
// Ends at 360, not 0, so rest leaves rotate alone or leaving would unwind it.
const sweep: Variants = {
  rest: {},
  hover: { rotate: [0, 360], transition: { duration: 0.6, ease: 'easeInOut', delay: 0.15 } },
};
export const Timer: NavIcon = (p) => (
  <Svg {...p}>
    <circle cx="12" cy="14" r="8" />
    <m.line
      variants={sweep}
      style={{ originX: '12px', originY: '14px', transformBox: 'view-box' }}
      x1="12"
      x2="15"
      y1="14"
      y2="11"
    />
    <m.line
      variants={wiggle({ y: [0, 1.5, 0] }, { duration: 0.3, ease: 'easeInOut' })}
      x1="10"
      x2="14"
      y1="2"
      y2="2"
    />
  </Svg>
);

// Profiles: a ripple runs down the lines.
const wave = (i: number): Variants => wiggle({ x: [0, -2, 2, 0] }, { ...quick, delay: i * 0.08 });
export const Waves: NavIcon = (p) => (
  <Svg {...p}>
    <m.path variants={wave(0)} d="M2 5q2.5 2 5 0t5 0 5 0 5 0" />
    <m.path variants={wave(1)} d="M2 12q2.5 2 5 0t5 0 5 0 5 0" />
    <m.path variants={wave(2)} d="M2 19q2.5 2 5 0t5 0 5 0 5 0" />
  </Svg>
);

// Machines: steam rises off the cup.
const steam = (i: number): Variants =>
  wiggle(
    { y: [0, -2, 0], opacity: [1, 0.2, 1] },
    { duration: 0.6, ease: 'easeInOut', delay: i * 0.1 },
  );
export const Coffee: NavIcon = (p) => (
  <Svg {...p}>
    <m.path variants={steam(0)} d="M6 2v2" />
    <m.path variants={steam(1)} d="M10 2v2" />
    <m.path variants={steam(2)} d="M14 2v2" />
    <path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1" />
  </Svg>
);

// Grinders: the burr turns.
export const Cog: NavIcon = (p) => (
  <Svg {...p}>
    <m.g variants={{ rest: { rotate: 0 }, hover: { rotate: 90, transition: spring } }}>
      <path d="M11 10.27 7 3.34" />
      <path d="m11 13.73-4 6.93" />
      <path d="M12 22v-2" />
      <path d="M12 2v2" />
      <path d="M14 12h8" />
      <path d="m17 20.66-1-1.73" />
      <path d="m17 3.34-1 1.73" />
      <path d="M2 12h2" />
      <path d="m20.66 17-1.73-1" />
      <path d="m20.66 7-1.73 1" />
      <path d="m3.34 17 1.73-1" />
      <path d="m3.34 7 1.73 1" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="12" cy="12" r="8" />
    </m.g>
  </Svg>
);

// My coffees: the bean rocks.
export const Bean: NavIcon = (p) => (
  <Svg {...p}>
    <m.g variants={wiggle({ rotate: [0, -14, 10, -4, 0] }, { duration: 0.6, ease: 'easeInOut' })}>
      <path d="M10.165 6.598C9.954 7.478 9.64 8.36 9 9c-.64.64-1.521.954-2.402 1.165A6 6 0 0 0 8 22c7.732 0 14-6.268 14-14a6 6 0 0 0-11.835-1.402Z" />
      <path d="M5.341 10.62a4 4 0 1 0 5.279-5.28" />
    </m.g>
  </Svg>
);

// Explore: the needle swings and settles.
export const Compass: NavIcon = (p) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="10" />
    <m.path
      variants={wiggle({ rotate: [0, 70, -25, 10, 0] }, { duration: 0.8, ease: 'easeInOut' })}
      d="m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z"
    />
  </Svg>
);

// My account: a nod.
export const UserRound: NavIcon = (p) => (
  <Svg {...p}>
    <m.circle variants={wiggle({ y: [0, 1.5, -1, 0] })} cx="12" cy="8" r="5" />
    <path d="M20 21a8 8 0 0 0-16 0" />
  </Svg>
);

// The ring takes lucide's 2px stroke to match its neighbours; the tie is filled, as Fellow draws it.
export const FellowMark: NavIcon = (p) => (
  <Svg {...p}>
    <circle cx="12" cy="8.5" r="5.6" />
    <m.path
      variants={wiggle({ rotate: [0, -12, 9, -4, 0] }, { duration: 0.6, ease: 'easeInOut' })}
      style={{ originX: '12px', originY: '19.65px', transformBox: 'view-box' }}
      fill="currentColor"
      stroke="none"
      d="M5 16.8 10.9 18.7h2.2l5.9-1.9v5.7l-5.9-1.9h-2.2L5 22.5z"
    />
  </Svg>
);

// Getting started: the leaves lift.
const leaf = (rotate: number, delay: number): Variants =>
  wiggle(
    { rotate: [0, rotate, 0], scale: [1, 1.12, 1] },
    { duration: 0.55, ease: 'easeInOut', delay },
  );
export const Sprout: NavIcon = (p) => (
  <Svg {...p}>
    <m.path
      variants={leaf(-10, 0.08)}
      style={{ originX: 0, originY: 1 }}
      d="M14 9.536V7a4 4 0 0 1 4-4h1.5a.5.5 0 0 1 .5.5V5a4 4 0 0 1-4 4 4 4 0 0 0-4 4c0 2 1 3 1 5a5 5 0 0 1-1 3"
    />
    <m.path
      variants={leaf(10, 0)}
      style={{ originX: 1, originY: 1 }}
      d="M4 9a5 5 0 0 1 8 4 5 5 0 0 1-8-4"
    />
    <path d="M5 21h14" />
  </Svg>
);

// What's new: the megaphone tilts up and calls.
export const Megaphone: NavIcon = (p) => (
  <Svg {...p}>
    <m.g
      variants={wiggle({ rotate: [0, -12, 4, -6, 0] }, { duration: 0.6, ease: 'easeInOut' })}
      style={{ originX: 0.2, originY: 0.7 }}
    >
      <path d="M11 6a13 13 0 0 0 8.4-2.8A1 1 0 0 1 21 4v12a1 1 0 0 1-1.6.8A13 13 0 0 0 11 14H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z" />
      <path d="M6 14a12 12 0 0 0 2.4 7.2 2 2 0 0 0 3.2-2.4A8 8 0 0 1 10 14" />
      <path d="M8 6v8" />
    </m.g>
  </Svg>
);

// Changelog: the book flexes, spine and covers together.
export const BookOpen: NavIcon = (p) => (
  <Svg {...p}>
    <m.g
      variants={wiggle({ scaleY: [1, 0.88, 1] }, { duration: 0.45, ease: 'easeInOut' })}
      style={{ originY: 1 }}
    >
      <path d="M12 5v16" />
      <path d="M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z" />
    </m.g>
  </Svg>
);

// About: the bubble tilts on its tail while the brackets part.
const bracket = (dx: number): Variants =>
  wiggle({ x: [0, dx, -dx / 2, 0] }, { duration: 0.6, ease: 'easeInOut' });
export const MessageCircleCode: NavIcon = (p) => (
  <Svg {...p}>
    <m.g
      variants={wiggle(
        { rotate: [0, 8, -8, 2, 0] },
        { duration: 0.8, ease: 'easeInOut', times: [0, 0.4, 0.6, 0.8, 1] },
      )}
      style={{ originX: 0, originY: 1 }}
    >
      <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
      <m.path variants={bracket(-1.5)} d="M10 9.5 8 12l2 2.5" />
      <m.path variants={bracket(1.5)} d="m14 9.5 2 2.5-2 2.5" />
    </m.g>
  </Svg>
);

// Install: apps land on the home screen one by one, then clear together (after animate-ui's Smartphone).
const APPS = [5, 8.5].flatMap((y) => [7.4, 10.9, 14.4].map((x) => ({ x, y })));
const app = (i: number): Variants =>
  wiggle(
    { opacity: [0, 0, 1, 1, 0] },
    { duration: 1.5, ease: 'easeInOut', times: [0, 0.04 + i * 0.09, 0.14 + i * 0.09, 0.8, 1] },
  );
export const Smartphone: NavIcon = (p) => (
  <Svg {...p}>
    <rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
    <path d="M12 18h.01" />
    {APPS.map(({ x, y }, i) => (
      <m.rect
        key={i}
        variants={app(i)}
        x={x}
        y={y}
        width="2.2"
        height="2.2"
        rx="0.5"
        fill="currentColor"
        stroke="none"
      />
    ))}
  </Svg>
);

// Menu: the lines slide out and back in turn, top to bottom.
const line = (i: number): Variants =>
  wiggle({ x: [0, 3, 0] }, { ...quick, duration: 0.35, delay: i * 0.06 });
export const Menu: NavIcon = (p) => (
  <Svg {...p}>
    <m.path variants={line(0)} d="M4 5h16" />
    <m.path variants={line(1)} d="M4 12h16" />
    <m.path variants={line(2)} d="M4 19h16" />
  </Svg>
);

// Add: both strokes turn a quarter, the upright a beat behind (after animate-ui's Plus).
// Unlike the wiggles, the turn holds while hovered and turns back on leave.
const turn = (delay: number): Variants => ({
  rest: { rotate: 0, transition: { duration: 0.25, ease: 'easeOut', delay } },
  hover: { rotate: 90, transition: { duration: 0.25, ease: 'easeOut', delay } },
});
const plusCentre = { originX: '12px', originY: '12px', transformBox: 'view-box' } as const;
export const Plus: NavIcon = (p) => (
  <Svg {...p}>
    <m.path variants={turn(0.06)} style={plusCentre} d="M12 5v14" />
    <m.path variants={turn(0)} style={plusCentre} d="M5 12h14" />
  </Svg>
);

// Copy: the two sheets part, and stay parted while hovered (after animate-ui's Copy).
const part = (d: number): Variants => ({
  rest: { x: 0, y: 0, transition: { duration: 0.3, ease: 'easeInOut' } },
  hover: { x: d, y: d, transition: { duration: 0.3, ease: 'easeInOut' } },
});
export const Copy: NavIcon = (p) => (
  <Svg {...p}>
    <m.rect variants={part(1)} width="14" height="14" x="8" y="8" rx="2" ry="2" />
    <m.path variants={part(-1)} d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </Svg>
);

// Arrow: it slides ahead while hovered, and back on leave (after animate-ui's ArrowRight).
const ahead: Variants = {
  rest: { x: 0, transition: { duration: 0.3, ease: 'easeInOut' } },
  hover: { x: 4, transition: { duration: 0.3, ease: 'easeInOut' } },
};
export const ArrowRight: NavIcon = (p) => (
  <Svg {...p}>
    <m.g variants={ahead}>
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </m.g>
  </Svg>
);

// Camera: it clicks, the body giving a little as the lens closes and opens (after animate-ui's Camera).
const press = wiggle({ scale: [1, 0.94, 1] }, { duration: 0.4, ease: 'easeInOut' });
const shutter = wiggle({ scale: [1, 0.7, 1.1, 1] }, { duration: 0.5, ease: 'easeInOut' });
export const Camera: NavIcon = (p) => (
  <Svg {...p}>
    <m.g variants={press}>
      <path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z" />
      <m.circle variants={shutter} cx="12" cy="13" r="3" />
    </m.g>
  </Svg>
);

// Trash: the lid lifts off the can while hovered, and shuts on leave (after animate-ui's Trash2).
const lift: Transition = { duration: 0.3, ease: 'easeInOut' };
const lid: Variants = { rest: { y: 0, transition: lift }, hover: { y: -1, transition: lift } };
const slats: Variants = { rest: { y: 0, transition: lift }, hover: { y: 1, transition: lift } };
const can: Variants = {
  rest: { y: 0, d: 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6', transition: lift },
  hover: { y: 1, d: 'M19 8v12c0 1-1 2-2 2H7c-1 0-2-1-2-2V8', transition: lift },
};
export const Trash2: NavIcon = (p) => (
  <Svg {...p}>
    <m.g variants={lid}>
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
      <path d="M3 6h18" />
    </m.g>
    <m.path variants={can} d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
    <m.path variants={slats} d="M10 11v6M14 11v6" />
  </Svg>
);

// Send: the plane ducks, shoots off the right and glides back in from the left (after animate-ui's SendHorizontal).
// Clipped to the icon's box, so it leaves the button rather than flying over its neighbours.
const flight: Transition = { duration: 1.2, ease: 'easeInOut', times: [0, 0.25, 0.5, 0.5, 1] };
const fly: Variants = {
  // Snaps home, so a pointer leaving mid-flight doesn't slide the plane back across the button.
  rest: { x: 0, scale: 1, transition: { duration: 0 } },
  hover: {
    x: [0, -2, 24, -29, 0],
    scale: [1, 0.8, 1, 1, 1],
    transition: { x: flight, scale: { duration: 1.2, ease: 'easeInOut' } },
  },
};
export function SendHorizontal(p: NavIconProps) {
  const clip = useId();
  return (
    <Svg {...p}>
      <clipPath id={clip}>
        <rect x="-1" y="-1" width="26" height="26" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <m.g variants={fly}>
          <path d="M3.714 3.048a.498.498 0 0 0-.683.627l2.843 7.627a2 2 0 0 1 0 1.396l-2.842 7.627a.498.498 0 0 0 .682.627l18-8.5a.5.5 0 0 0 0-.904z" />
          <path d="M6 12h16" />
        </m.g>
      </g>
    </Svg>
  );
}
