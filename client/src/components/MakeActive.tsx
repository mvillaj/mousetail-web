import { useState } from 'react';
import { Check, Coffee } from 'lucide-react';
import { useActive } from '../hooks/useActive';
import { api } from '../lib/api';
import { ArrowRight } from './NavIcons';
import { Banner, Working } from './ui';

// Where a successful send landed, as /fellow/push answers it.
export interface SentTo {
  deviceId?: string;
  fellowProfileId?: string;
  // Already the machine's active profile, so it says so instead of offering.
  active?: boolean;
}

export const setActiveProfile = (deviceId: string, profileId: string) =>
  api(`/fellow/devices/${deviceId}/active-profile`, { method: 'PUT', body: { profileId } });

// For a profile that is on the machine: select it there too, or say that it already is.
export default function MakeActive({ sent }: { sent: SentTo }) {
  const [state, setState] = useState<'idle' | 'working' | 'active'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [pointedAt, pointerHandlers] = useActive();
  const { deviceId, fellowProfileId, active } = sent;
  if (!deviceId || !fellowProfileId) return null;
  if (active) {
    return (
      <div className="make-active" data-active="">
        <Coffee className="make-active-icon" aria-hidden="true" />
        <p>This is your active profile.</p>
      </div>
    );
  }

  async function makeActive(device: string, profile: string) {
    if (state !== 'idle') return;
    setState('working');
    setError(null);
    try {
      await setActiveProfile(device, profile);
      setState('active');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setState('idle');
    }
  }

  return (
    <>
      <div className="make-active">
        <Coffee className="make-active-icon" aria-hidden="true" />
        <div className="make-active-copy">
          <p>Ready to brew?</p>
          <p className="small dim" role="status">
            {state === 'active'
              ? 'This is now the active profile on your ES1.'
              : 'Set this as the active profile on your ES1.'}
          </p>
        </div>
        {/* aria-disabled rather than disabled, so the button keeps focus while it works. */}
        <button
          className="btn make-active-btn"
          data-done={state === 'active' ? '' : undefined}
          aria-disabled={state !== 'idle'}
          aria-busy={state === 'working'}
          onClick={() => makeActive(deviceId, fellowProfileId)}
          {...pointerHandlers}
        >
          {state === 'working' ? (
            <Working label="Activating" />
          ) : state === 'active' ? (
            <>
              <Check aria-hidden="true" />
              Active
            </>
          ) : (
            <>
              Activate
              <ArrowRight animate={pointedAt} />
            </>
          )}
        </button>
      </div>
      {error ? <Banner kind="bad">Couldn’t activate it: {error}</Banner> : null}
    </>
  );
}
