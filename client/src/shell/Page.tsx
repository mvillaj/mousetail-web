import { useIsPresent, type Transition, type Variants } from 'motion/react';
import * as m from 'motion/react-m';

// Both pages fade at once, starting on the tap; the 8px drop keeps their titles from lining up.
// The drop moves `top`, not a transform: a transform would pin a page's fixed bars and sheets to the page while it runs.
const PAGE_FADE: Transition = { duration: 0.2, ease: [0.25, 0.1, 0.25, 1] };
const PAGE: Variants = {
  enter: (still: boolean) => (still ? { opacity: 1, top: 0 } : { opacity: 0, top: 8 }),
  shown: { opacity: 1, top: 0, transition: PAGE_FADE },
  leave: (still: boolean) => ({ opacity: 0, transition: still ? { duration: 0 } : PAGE_FADE }),
};

// The leaving page lies over the new one while it fades: inert, so taps and screen readers reach the new one.
export default function Page({ still, children }: { still: boolean; children: React.ReactNode }) {
  const present = useIsPresent();
  return (
    <m.div
      className="page"
      inert={!present}
      custom={still}
      variants={PAGE}
      initial="enter"
      animate="shown"
      exit="leave"
    >
      {children}
    </m.div>
  );
}
