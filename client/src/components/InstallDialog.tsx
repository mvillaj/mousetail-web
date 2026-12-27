import type { ReactNode } from 'react';
import type { InstallGuide } from '../lib/install';
import { Modal } from './ui';

const HOME_SCREEN =
  'Open Mousetail straight from your home screen, full screen beside the machine, with no tab to find first.';
const DESKTOP = 'Open Mousetail straight from your computer, in a window of its own.';

const GUIDES: Record<InstallGuide, { benefit: string; steps: ReactNode[]; note?: string }> = {
  ios: {
    benefit: HOME_SCREEN,
    steps: [
      <>
        Tap <b>Share</b>. If you don’t see it, look in the browser’s <b>•••</b> menu.
      </>,
      <>
        Scroll down and choose <b>Add to Home Screen</b>.
      </>,
      <>
        Tap <b>Add</b>.
      </>,
    ],
    note: 'Not listed? Open Mousetail in Safari and try again there.',
  },
  android: {
    benefit: HOME_SCREEN,
    steps: [
      <>Open the browser’s menu.</>,
      <>
        Choose <b>Add to Home screen</b> or <b>Install app</b>.
      </>,
      <>Confirm when your browser asks.</>,
    ],
  },
  'mac-safari': {
    benefit: DESKTOP,
    steps: [
      <>
        In the menu bar, open <b>File</b>.
      </>,
      <>
        Choose <b>Add to Dock</b>.
      </>,
      <>
        Click <b>Add</b>.
      </>,
    ],
  },
};

// For browsers that leave installing to the user.
export default function InstallDialog({
  guide,
  onClose,
}: {
  guide: InstallGuide;
  onClose: () => void;
}) {
  const { benefit, steps, note } = GUIDES[guide];
  return (
    <Modal title="Mousetail, one tap away." narrow onClose={onClose}>
      <div className="install">
        <div className="install-lead">
          <img src="/pwa-192x192.png" alt="" width={56} height={56} />
          <p>{benefit}</p>
        </div>
        <ol className="install-steps" aria-label="How to install">
          {steps.map((step, i) => (
            <li key={i}>
              <span>{step}</span>
            </li>
          ))}
        </ol>
        {note ? <p className="small dim">{note}</p> : null}
      </div>
    </Modal>
  );
}
