import { Bluetooth } from 'lucide-react';
import { useScale } from '../hooks/useScale';
import { connectScale, disconnectScale, scaleSupported, type ScaleProblem } from '../lib/scale';

const PROBLEMS: Record<ScaleProblem, string> = {
  'not-picked':
    'No scale picked. If yours wasn’t listed, check that it’s on and not connected to another device or app.',
  unreachable:
    'Couldn’t connect. Check that the scale is on and not connected to another device or app, then try again.',
  lost: 'The scale disconnected. Connect it again, or type the yield.',
};

export default function ScaleControl() {
  const { status, problem, weightG, pouring } = useScale((s) => s);
  if (!scaleSupported()) return null;

  return (
    <div className="scale-control">
      {status === 'on' ? (
        <>
          <span className="scale-weight">
            <span className="small dim">{pouring ? 'Pouring' : 'Scale'}</span>
            <span className="mono">{weightG == null ? '–' : `${weightG.toFixed(1)} g`}</span>
          </span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={disconnectScale}>
            Disconnect
          </button>
        </>
      ) : (
        <button
          type="button"
          className="btn btn-sm"
          disabled={status === 'connecting'}
          onClick={() => void connectScale()}
        >
          <Bluetooth aria-hidden="true" />
          {status === 'connecting' ? 'Connecting…' : 'Connect scale'}
        </button>
      )}
      <p className="shot-log-hint" role="status">
        {problem ? PROBLEMS[problem] : null}
      </p>
    </div>
  );
}
