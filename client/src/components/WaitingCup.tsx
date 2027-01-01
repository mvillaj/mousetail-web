import { useState, type ReactNode } from 'react';

// Holds a cup, its coffee slowly turning, and what is being waited for. It takes no room of its own,
// fades in once the wait is `shown` and out once it is `done`, then leaves. A quick load never shows
// it. The page announces the wait, so this is decoration.
export default function WaitingCup({
  shown,
  done,
  className,
  children,
}: {
  shown: boolean;
  done: boolean;
  className: string;
  children: ReactNode;
}) {
  const [phase, setPhase] = useState<'held' | 'shown' | 'gone'>(done ? 'gone' : 'held');
  if (phase === 'held' && (done || shown)) setPhase(done ? 'gone' : 'shown');
  if (phase === 'gone') return null;
  return (
    <div
      className={`waiting-cup ${className}`}
      data-shown={(phase === 'shown' && !done) || undefined}
      aria-hidden="true"
      onTransitionEnd={(e) => {
        if (done && e.target === e.currentTarget) setPhase('gone');
      }}
    >
      {children}
    </div>
  );
}
