import { useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { CircleX } from 'lucide-react';
import CheckMark from './CheckMark';
import { EASE_OUT_QUINT, motionReady } from '../lib/motion';

// The parts of the send-to-Fellow dialog: three steps as dots on a line, and how it ended.
export interface SendOutcome {
  ok: boolean;
  message: string;
}

type SendStep = { step: 'confirm' } | { step: 'sending' } | { step: 'done'; result: SendOutcome };

const SEND_STEPS = [
  { step: 'confirm', label: 'Confirm' },
  { step: 'sending', label: 'Send' },
  { step: 'done', label: 'Done' },
] as const;

export function SendSteps({ flow }: { flow: SendStep }) {
  const at = SEND_STEPS.findIndex((s) => s.step === flow.step);
  return (
    <ol className="send-steps" aria-label="Sending to Fellow">
      {SEND_STEPS.map(({ step, label }, i) => (
        <li
          key={step}
          className={`send-step ${i < at ? 'past' : i === at ? 'now' : 'next'}`}
          data-result={
            step === 'done' && flow.step === 'done' ? (flow.result.ok ? 'good' : 'bad') : undefined
          }
          aria-current={i === at ? 'step' : undefined}
        >
          <span
            className={`send-dot${step === 'sending' && flow.step === 'sending' ? ' pulse' : ''}`}
            aria-hidden="true"
          />
          {label}
        </li>
      ))}
    </ol>
  );
}

// The tint opens as a circle from the icon, the message rises after it, and a success draws its check.
export function SendResult({ result }: { result: SendOutcome }) {
  const reduce = useReducedMotion() ?? false;
  const move = motionReady() && !reduce;
  const fade = motionReady() && reduce;
  return (
    <m.div
      className={`send-result ${result.ok ? 'good' : 'bad'}`}
      initial={move ? { clipPath: 'circle(20px at 50% 42px)' } : fade ? { opacity: 0 } : false}
      animate={{
        clipPath: 'circle(260px at 50% 42px)',
        opacity: 1,
        transitionEnd: { clipPath: 'none' },
      }}
      transition={{ duration: move ? 0.55 : 0.2, ease: [0.33, 1, 0.68, 1] }}
    >
      {result.ok ? (
        <CheckMark className="send-mark" draw={move} />
      ) : (
        <CircleX className="send-mark" strokeWidth={2} aria-hidden="true" />
      )}
      <m.p
        initial={move ? { opacity: 0, y: 6 } : false}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.18, duration: 0.4, ease: EASE_OUT_QUINT }}
      >
        {result.message}
      </m.p>
    </m.div>
  );
}
