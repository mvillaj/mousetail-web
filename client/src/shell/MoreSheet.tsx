import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { useGoing } from '../hooks/useGoing';
import { usePageScrollLock } from '../hooks/usePageScrollLock';
import { MOTION } from '../lib/motion';
import type { WhatsNewEntry, navFor } from './navLinks';
import Nav from './Nav';
import AccountSettings from './AccountSettings';

// Destinations the tab bar already carries, so the sheet doesn't repeat them.
const IN_TAB_BAR = new Set(['/', '/shots', '/coffees']);

const SHEET_OUT_MS = MOTION.exit * 1000;

export default function MoreSheet({
  groups,
  whatsNew,
  onClose,
}: {
  groups: ReturnType<typeof navFor>;
  whatsNew?: WhatsNewEntry;
  onClose: () => void;
}) {
  const location = useLocation();
  const rest = groups
    .map((g) => ({ ...g, links: g.links.filter((l) => !IN_TAB_BAR.has(l.to)) }))
    .filter((g) => g.links.length > 0);
  const [opened] = useState(location);
  // Play the sheet out before unmounting, so it fades away rather than vanishing.
  const [closeTapped, setCloseTapped] = useState(false);
  const close = () => setCloseTapped(true);
  const [going, setGoing] = useGoing();
  // A link closes it in the commit that brings the new page, so it uncovers that page and never the one being left.
  const closing = closeTapped || location.key !== opened.key;
  useEffect(() => {
    if (!closing) return;
    // Matches the exit in styles/app/shell/_mobile-bars.scss; also covers reduced motion, which has none.
    const t = window.setTimeout(onClose, SHEET_OUT_MS);
    return () => window.clearTimeout(t);
  }, [closing, onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setCloseTapped(true);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // Hold the page still so a drag on the sheet never scrolls it.
  usePageScrollLock();
  // onClick, not mousedown: iOS Safari sends no mouse events for a tap on a plain div.
  return (
    <div
      className="sheet-overlay"
      data-closing={closing || undefined}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <div className="sheet" role="dialog" aria-modal="true" aria-label="More">
        <div className="sheet-head">
          <h2>More</h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={close}
            aria-label="Close"
            title="Close"
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="sheet-body">
          {/* The page it opened on stays marked, so no other tile lights up as it goes. */}
          <Nav
            groups={rest}
            short
            from={opened.pathname}
            going={going}
            onGo={setGoing}
            whatsNew={
              whatsNew && {
                ...whatsNew,
                open: () => {
                  close();
                  whatsNew.open();
                },
              }
            }
          />
          <AccountSettings inline />
        </div>
      </div>
    </div>
  );
}
