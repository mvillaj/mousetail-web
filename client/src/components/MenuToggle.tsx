import type { Transition, Variants } from 'motion/react';
import * as m from 'motion/react-m';

// Menu that turns into a close (after animate-ui's Menu): the outer lines cross at the middle as the middle one fades.
// A state, not a hover move, so reduced motion still shows it, just without the turn.
const MORPH: Transition = { type: 'spring', stiffness: 260, damping: 20 };
const toX = (y: number, rotate: number): Variants => ({
  rest: { y: 0, rotate: 0, transition: MORPH },
  open: { y, rotate, transition: MORPH },
});
const lineCentre = (y: number) =>
  ({ originX: '12px', originY: `${y}px`, transformBox: 'view-box' }) as const;
export default function MenuToggle({ open, className }: { open: boolean; className?: string }) {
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
      className={className}
      aria-hidden="true"
      initial={false}
      animate={open ? 'open' : 'rest'}
    >
      <m.path variants={toX(7, 45)} style={lineCentre(5)} d="M4 5h16" />
      <m.path variants={{ rest: { opacity: 1 }, open: { opacity: 0 } }} d="M4 12h16" />
      <m.path variants={toX(-7, -45)} style={lineCentre(19)} d="M4 19h16" />
    </m.svg>
  );
}
