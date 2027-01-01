import { usePlaceholderShown } from '../hooks/useDelayPassed';

// The page's bare ground, until it is known whether this is the app or the landing page.
export default function Loading() {
  // Draws nothing to take over from, but its wait counts towards the page's placeholders.
  usePlaceholderShown({ drawn: false });
  return <div className="boot" aria-busy="true" />;
}
