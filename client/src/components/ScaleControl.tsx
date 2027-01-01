import { Bluetooth, BluetoothOff, ChevronDown, Unplug } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useScale } from '../hooks/useScale';
import { popoverFade } from '../lib/motion';
import { connectScale, disconnectScale, scaleSupported, type ScaleProblem } from '../lib/scale';
import CardMenu from './CardMenu';

// Losing the scale is said by the button; its words here are for a screen reader.
const PROBLEMS: Record<ScaleProblem, string> = {
  'no-bluetooth': 'Bluetooth isn’t available. Turn it on for this device, then try again.',
  unreachable: 'Couldn’t connect. Make sure your scale is on and isn’t connected to another app.',
  lost: 'The scale disconnected.',
};

const LABELS = {
  off: 'Connect scale',
  connecting: 'Connecting…',
  lost: 'Reconnect scale',
} as const;

// Readings come about ten times a second, so only this part renders with them.
function ScaleWeight() {
  const weightG = useScale((s) => s.weightG);
  return (
    <span className="scale-weight mono">{weightG == null ? '–' : `${weightG.toFixed(1)} g`}</span>
  );
}

export default function ScaleControl() {
  const status = useScale((s) => s.status);
  const problem = useScale((s) => s.problem);
  const name = useScale((s) => s.name) ?? 'Scale';
  if (!scaleSupported()) return null;

  const on = status === 'on';
  const face = status === 'off' && problem === 'lost' ? 'lost' : status;
  const text = face === 'on' ? name : LABELS[face];
  const Icon = face === 'lost' ? BluetoothOff : Bluetooth;

  return (
    <>
      <div className="scale-control">
        {on ? <ScaleWeight /> : null}
        <CardMenu
          label={on ? `${name}, connected` : text}
          items={[{ label: 'Disconnect', icon: Unplug, onSelect: disconnectScale }]}
          trigger={{
            className: 'scale-button',
            onPress: on ? undefined : () => void connectScale(),
            content: (
              <AnimatePresence initial={false}>
                <m.span key={face} className="scale-face" data-face={face} {...popoverFade()}>
                  <span className="scale-mark">
                    {on ? <i className="scale-dot" /> : <Icon aria-hidden="true" />}
                  </span>
                  <span
                    className="scale-label"
                    data-hold={face === 'connecting' ? LABELS.off : undefined}
                  >
                    {text}
                  </span>
                  {on ? <ChevronDown className="scale-chevron" aria-hidden="true" /> : null}
                </m.span>
              </AnimatePresence>
            ),
          }}
        />
      </div>
      <p
        className={problem && problem !== 'lost' ? 'shot-log-hint scale-problem' : 'sr-only'}
        role="status"
      >
        {problem ? PROBLEMS[problem] : null}
      </p>
    </>
  );
}
