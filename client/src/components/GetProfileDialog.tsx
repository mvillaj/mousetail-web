import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Send } from 'lucide-react';
import {
  FELLOW_SESSION_EXPIRED,
  type BrewProfileRecord,
  type FellowConnectionStatus,
  type FellowDevice,
} from '@brewlab/shared';
import { api, ApiError } from '../lib/api';
import { Banner, Modal, Working } from './ui';
import BrewLink from './BrewLink';
import MakeActive, { type SentTo } from './MakeActive';
import { SendResult, SendSteps, type SendOutcome } from './SendFlow';

// The server's default target: the first machine that takes espresso profiles. Null without a working connection.
export function espressoMachine(status: FellowConnectionStatus | null): FellowDevice | null {
  return status?.optedIn && status.connected && !status.expired
    ? (status.devices.find((d) => d.supportsEspressoProfiles) ?? null)
    : null;
}

// Getting someone's profile onto your machine: sent through the integration, or loaded from its brew.link.
// The send walks the same three steps as Send to Fellow on the profile page.
type GetStep =
  | { step: 'confirm' }
  | { step: 'sending' }
  | { step: 'done'; result: SendOutcome & SentTo; copyId: string | null; expired: boolean }
  | { step: 'link' };

export default function GetProfileDialog({
  profile,
  machine,
  savedCopy,
  onCopied,
  onClose,
}: {
  profile: BrewProfileRecord;
  // The machine a push goes to. Null without a working Fellow connection.
  machine: FellowDevice | null;
  // A copy made earlier, by a push Fellow refused or by "save a copy". Sending again reuses it.
  savedCopy: string | null;
  onCopied: (copyId: string) => void;
  onClose: () => void;
}) {
  const [flow, setFlow] = useState<GetStep>(machine ? { step: 'confirm' } : { step: 'link' });
  const [copy, setCopy] = useState<
    | { state: 'idle' }
    | { state: 'saving' }
    | { state: 'saved'; id: string }
    | { state: 'failed'; message: string }
  >({ state: 'idle' });

  // Focus lands on the first way out once the send ends, as it does on the profile page.
  const doneActions = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (flow.step === 'done') doneActions.current?.querySelector<HTMLElement>('a, button')?.focus();
  }, [flow.step]);

  // A copy keeps the profile on your shelf tied to the one on the machine, which a brew.link can't.
  async function copyAndSend() {
    setFlow({ step: 'sending' });
    let copyId = savedCopy;
    try {
      if (!copyId) {
        const clone = await api<BrewProfileRecord>(`/profiles/${profile.id}/clone`, {
          method: 'POST',
        });
        copyId = clone.id;
        onCopied(clone.id);
      }
      const res = await api<{ message: string } & SentTo>(`/fellow/push/${copyId}`, {
        method: 'POST',
        body: { deviceId: machine?.id },
      });
      setFlow({
        step: 'done',
        result: { ...res, ok: true, message: `${res.message} A copy is in your profiles.` },
        copyId,
        expired: false,
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      const body = err instanceof ApiError ? err.body : null;
      const expired =
        typeof body === 'object' &&
        body !== null &&
        'code' in body &&
        body.code === FELLOW_SESSION_EXPIRED;
      setFlow({
        step: 'done',
        result: {
          ok: false,
          message: copyId ? `It’s in your profiles, but Fellow didn’t take it: ${reason}` : reason,
        },
        copyId,
        expired,
      });
    }
  }

  async function saveCopy() {
    setCopy({ state: 'saving' });
    try {
      const clone = await api<BrewProfileRecord>(`/profiles/${profile.id}/clone`, {
        method: 'POST',
      });
      setCopy({ state: 'saved', id: clone.id });
      onCopied(clone.id);
    } catch (err) {
      setCopy({ state: 'failed', message: err instanceof Error ? err.message : String(err) });
    }
  }

  const title =
    flow.step === 'link'
      ? 'Get profile'
      : flow.step === 'confirm'
        ? 'Send to Fellow?'
        : flow.step === 'sending'
          ? 'Sending…'
          : flow.result.ok
            ? 'Sent'
            : flow.copyId
              ? 'Saved, not sent'
              : 'Not sent';

  return (
    <Modal title={title} narrow dismissible={flow.step !== 'sending'} onClose={onClose}>
      <div className="send-flow">
        {flow.step === 'link' ? (
          profile.shareLink ? (
            <>
              <p className="m-0">Opens “{profile.name}” in the Fellow app, ready to brew.</p>
              <BrewLink link={profile.shareLink} name={profile.name} />
              {copy.state === 'saved' ? (
                <p className="small dim m-0">
                  Saved. <Link to={`/profiles/${copy.id}`}>Open your copy</Link>
                </p>
              ) : (
                <>
                  {copy.state === 'failed' ? (
                    <Banner kind="bad">Couldn’t save a copy: {copy.message}</Banner>
                  ) : null}
                  <button
                    className="btn"
                    onClick={saveCopy}
                    disabled={copy.state === 'saving'}
                    aria-busy={copy.state === 'saving'}
                  >
                    {copy.state === 'failed' ? 'Try again' : 'Also save a copy to my profiles'}
                  </button>
                </>
              )}
            </>
          ) : null
        ) : (
          <>
            {/* Present from the first step, so screen readers hear each change. */}
            <p className="sr-only" role="status">
              {flow.step === 'sending'
                ? 'Sending'
                : flow.step === 'done'
                  ? `${title}. ${flow.result.message}`
                  : ''}
            </p>
            <SendSteps flow={flow} />
            {flow.step === 'done' ? (
              <>
                <SendResult result={flow.result} />
                {flow.result.ok ? <MakeActive sent={flow.result} /> : null}
                <div className="send-actions fill" ref={doneActions}>
                  {flow.expired ? (
                    <Link className="btn btn-primary" to="/fellow">
                      Sign in to Fellow again
                    </Link>
                  ) : null}
                  {flow.copyId ? (
                    <Link className="btn" to={`/profiles/${flow.copyId}`}>
                      Open your copy
                    </Link>
                  ) : null}
                  <button className={flow.expired ? 'btn' : 'btn btn-primary'} onClick={onClose}>
                    Done
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="send-copy">
                  <p>
                    {savedCopy
                      ? `Sends your copy of “${profile.name}” to your custom folder on ${machine?.displayName}.`
                      : `Copies “${profile.name}” into your profiles, then adds it to your custom folder on ${machine?.displayName}.`}
                  </p>
                </div>
                <div className="send-actions">
                  {flow.step === 'sending' ? (
                    <button className="btn btn-primary" aria-disabled="true" aria-busy="true">
                      <Working label="Sending" />
                    </button>
                  ) : (
                    <button className="btn btn-primary" onClick={copyAndSend}>
                      <Send aria-hidden="true" />
                      Send
                    </button>
                  )}
                  <button className="btn" onClick={onClose} disabled={flow.step === 'sending'}>
                    Cancel
                  </button>
                </div>
                {profile.shareLink ? (
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => setFlow({ step: 'link' })}
                    disabled={flow.step === 'sending'}
                  >
                    Or open it in the Fellow app
                  </button>
                ) : null}
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
