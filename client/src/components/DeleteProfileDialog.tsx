import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FELLOW_SESSION_EXPIRED,
  type BrewProfileRecord,
  type FellowConnectionStatus,
} from '@brewlab/shared';
import { useActive } from '../hooks/useActive';
import { api, ApiError } from '../lib/api';
import Checkbox from './Checkbox';
import { Trash2 } from './NavIcons';
import { useToast } from './Toast';
import { Modal, Working } from './ui';

// The server's answer when Fellow refused or didn't reply. It asks Fellow first, so nothing was deleted here.
const FELLOW_FAILED = 424;

// Mirrors the server: only the user's own copy, on a machine this account can reach, can be deleted there.
function canDeleteOnFellow(p: BrewProfileRecord, fellow: FellowConnectionStatus | null): boolean {
  return (
    p.origin === 'custom' &&
    Boolean(p.fellowProfileId) &&
    p.machineState !== 'gone' &&
    Boolean(fellow?.optedIn && fellow.connected && !fellow.expired) &&
    Boolean(fellow?.devices.some((d) => d.id === p.sourceDeviceId))
  );
}

// What a delete that leaves Fellow alone leaves on the machine.
function whatStays(p: BrewProfileRecord): string | undefined {
  if (p.syncState === 'local' || p.machineState === 'gone') return undefined;
  return p.origin === 'factory' || p.origin === 'drop'
    ? 'Fellow’s original stays on your machine.'
    : 'The copy on your machine stays.';
}

interface Failure {
  // Fellow failed, so it can still be deleted from Mousetail alone.
  onFellow: boolean;
  expired: boolean;
  reason: string;
}

function failureOf(err: unknown): Failure {
  const body = err instanceof ApiError ? err.body : null;
  return {
    onFellow: err instanceof ApiError && err.status === FELLOW_FAILED,
    expired:
      typeof body === 'object' &&
      body !== null &&
      'code' in body &&
      body.code === FELLOW_SESSION_EXPIRED,
    // Without an answer the delete may or may not have gone through.
    reason:
      err instanceof ApiError
        ? err.message
        : 'Mousetail didn’t answer, so this may not have finished. Check your connection and try again.',
  };
}

export default function DeleteProfileDialog({
  profile: p,
  fellow,
  onDeleted,
  onFailed,
  onClose,
}: {
  profile: BrewProfileRecord;
  // Null without an answer about the Fellow connection.
  fellow: FellowConnectionStatus | null;
  onDeleted: () => void;
  // The list may be out of date: it can be gone already, or the answer was lost on the way.
  onFailed: () => void;
  onClose: () => void;
}) {
  const [alsoOnFellow, setAlsoOnFellow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pointedAt, pointerHandlers] = useActive();
  const toast = useToast();
  const offerFellow = canDeleteOnFellow(p, fellow);
  const stays = whatStays(p);

  // Opens on the safe choice, and hands focus back to the menu it came from.
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const opener = document.activeElement;
    cancel.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  async function remove() {
    if (busy) return;
    const onFellowToo = offerFellow && alsoOnFellow;
    setBusy(true);
    setFailure(null);
    try {
      await api(onFellowToo ? `/fellow/profiles/${p.id}` : `/profiles/${p.id}`, {
        method: 'DELETE',
      });
    } catch (err) {
      setFailure(failureOf(err));
      setBusy(false);
      onFailed();
      return;
    }
    toast({
      kind: 'success',
      title: `Deleted “${p.name}”`,
      description: onFellowToo ? 'Removed from Mousetail and Fellow.' : stays,
    });
    onDeleted();
  }

  return (
    <Modal title="Delete profile?" narrow dismissible={!busy} onClose={onClose}>
      <div className="delete-profile">
        <div className="delete-profile-copy">
          <p className="delete-profile-name">{p.name}</p>
          <p className="dim">
            This permanently deletes the profile from Mousetail.
            {stays && !offerFellow ? ` ${stays}` : ''}
          </p>
        </div>
        {offerFellow ? (
          <label className="checkbox delete-profile-fellow">
            <Checkbox
              checked={alsoOnFellow}
              onCheckedChange={(next) => {
                if (!busy) setAlsoOnFellow(next);
              }}
            />
            <span>
              Also delete from Fellow
              <span className="small dim">Removes it from your machine and the Fellow app.</span>
            </span>
          </label>
        ) : null}
        {/* Present from the start, so screen readers hear a failure arrive. */}
        <div className="delete-profile-error" role="alert">
          {failure ? (
            <p>
              {failure.expired ? (
                <>
                  Your Fellow sign-in has expired, so the profile is still in Mousetail.{' '}
                  <Link to="/fellow">Sign in to Fellow again</Link>, or clear the checkbox to delete
                  it only from Mousetail.
                </>
              ) : failure.onFellow ? (
                `Fellow didn’t confirm the delete, so the profile is still in Mousetail. ${failure.reason} Try again, or clear the checkbox to delete it only from Mousetail.`
              ) : (
                failure.reason
              )}
            </p>
          ) : null}
        </div>
        <div className="delete-profile-actions">
          <button className="btn btn-ghost" ref={cancel} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          {/* aria-disabled rather than disabled, so the button keeps focus while it works. */}
          <button
            className="btn btn-danger"
            aria-disabled={busy}
            aria-busy={busy}
            onClick={() => void remove()}
            {...pointerHandlers}
          >
            {busy ? (
              <Working label="Deleting" />
            ) : (
              <>
                <Trash2 animate={pointedAt} />
                Delete profile
              </>
            )}
          </button>
        </div>
      </div>
    </Modal>
  );
}
