import { useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Coffee, TriangleAlert, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  FELLOW_SESSION_EXPIRED,
  formatTemp,
  peakPressureBar,
  type Es1Profile,
  type FellowConnectionStatus,
  type FellowDevice,
  type ProfileOrigin,
} from '@brewlab/shared';
import { api, ApiError, useApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Banner, Empty, Field, Modal } from '../components/ui';
import Checkbox from '../components/Checkbox';
import { Tabs, type Tab } from '../components/Tabs';
import { setActiveProfile } from '../components/MakeActive';
import { EspressoMachineIcon } from '../components/EspressoMachineIcon';
import { fmt } from '../lib/format';
import { useTempUnit } from '../hooks/useTempUnit';

interface RemoteProfile {
  remoteId: string;
  name: string;
  origin: ProfileOrigin;
  editable: boolean;
  // Selected on the machine now.
  active?: boolean;
  profile: Es1Profile;
}

// The folders Fellow sorts a machine's profiles into, as the dialog's tabs.
type Folder = 'yours' | 'drops' | 'fellow';

const FOLDERS: { value: Folder; label: string; origins: ProfileOrigin[]; empty: string }[] = [
  { value: 'yours', label: 'Yours', origins: ['custom', 'local'], empty: 'None of yours yet' },
  { value: 'drops', label: 'Drops', origins: ['drop'], empty: 'No drops on this machine' },
  {
    value: 'fellow',
    label: "Fellow's own",
    origins: ['factory'],
    empty: "None of Fellow's own on this machine",
  },
];

// One key per user, so each account on this browser keeps its own choice.
const noteDismissedKey = (userId: string) => `brewlab.fellowNoteDismissed.${userId}`;

function noteDismissedBy(userId: string | undefined): boolean {
  if (!userId) return false;
  try {
    return localStorage.getItem(noteDismissedKey(userId)) != null;
  } catch {
    // Private mode: the note shows every visit.
    return false;
  }
}

function rememberNoteDismissed(userId: string | undefined, dismissed: boolean) {
  if (!userId) return;
  try {
    if (dismissed) localStorage.setItem(noteDismissedKey(userId), '1');
    else localStorage.removeItem(noteDismissedKey(userId));
  } catch {
    // Private mode: the choice lasts until the page reloads.
  }
}

// The server enforces the opt-in; this is where the user reads the terms.
export function OptInGate({ onEnabled }: { onEnabled: () => void }) {
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function enable() {
    setBusy(true);
    setError(null);
    try {
      await api('/fellow/opt-in', { method: 'POST', body: { accept: true } });
      onEnabled();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <h2>Experimental: read before turning on</h2>
        <span className="tag">off</span>
      </div>
      <ul className="fellow-risks">
        <li>
          Mousetail talks to Fellow through its private API. It is not public or documented, and it
          can change or stop working at any time, without notice.
        </li>
        <li>
          Profiles you send are written to your real Espresso Series 1. A wrong or malformed profile
          can pull bad shots, make the machine behave unexpectedly, or need a reset to clear.
        </li>
        <li>
          This feature is provided as is, with no warranty. You use it at your own risk, and
          Mousetail and its developer are not responsible for any damage to your machine, your
          Fellow account or its profiles, or anything else that results from using it.
        </li>
      </ul>
      <label className="checkbox fellow-accept">
        <Checkbox checked={accepted} onCheckedChange={setAccepted} />
        <span>I understand this is experimental and unofficial, and I use it at my own risk.</span>
      </label>
      {error ? (
        <div className="mt-4">
          <Banner kind="bad">{error}</Banner>
        </div>
      ) : null}
      <div className="fellow-actions">
        <button className="btn btn-primary" disabled={!accepted || busy} onClick={enable}>
          {busy ? 'Turning on…' : 'Turn on the Fellow integration'}
        </button>
      </div>
    </section>
  );
}

// Fellow refused the stored token: the page should ask for the password again.
function isExpiredError(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.body as { code?: unknown } | null)?.code === FELLOW_SESSION_EXPIRED
  );
}

// The account and devices are still known, so only the password is asked for.
function ReconnectCard({ email, onReconnected }: { email: string; onReconnected: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function reconnect(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/fellow/connect', { method: 'POST', body: { email, password } });
      setPassword('');
      onReconnected();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <h2>Sign in again</h2>
        <span className="tag">expired</span>
      </div>
      <p className="small dim">
        Fellow ended the session for <span className="mono">{email}</span>. Enter your Fellow
        password to pick up where you left off.
      </p>
      <form onSubmit={reconnect} className="stack fellow-form">
        <Field label="Fellow password">
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </Field>
        {error ? <Banner kind="bad">{error}</Banner> : null}
        <div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
      </form>
    </section>
  );
}

// The model only when it differs from the name, plus firmware; Fellow's ids mean nothing to users.
function DeviceMeta({ device }: { device: FellowDevice }) {
  const parts = [
    device.model && device.model !== device.displayName ? device.model : null,
    device.firmware ? `Firmware ${device.firmware}` : null,
  ].filter(Boolean);
  if (!parts.length) return null;
  return <div className="small dim mt-1">{parts.join(' · ')}</div>;
}

// One profile on the machine: what it is at a glance, and ways to select it there or copy it here.
function RemoteProfileRow({
  profile: p,
  importing,
  onImport,
  activating,
  onMakeActive,
}: {
  profile: RemoteProfile;
  importing: boolean;
  onImport: () => void;
  activating: boolean;
  // True once the machine has it.
  onMakeActive: () => Promise<boolean>;
}) {
  const importButton = useRef<HTMLButtonElement>(null);
  // The button goes once its profile is active, so focus moves to the one left in the row.
  async function makeActive() {
    if (await onMakeActive()) importButton.current?.focus();
  }
  const peak = peakPressureBar(p.profile);
  const tempUnit = useTempUnit();
  return (
    <div className="fellow-row">
      <div className="min-w-0">
        <div className="row-wrap tight">
          <strong>{p.name}</strong>
          {p.active ? <span className="tag good">active</span> : null}
          {!p.editable ? <span className="tag">read-only</span> : null}
        </div>
        <div className="small dim mt-1">
          <span className="mono">{p.profile.stages.length}</span> stages
          {peak != null ? (
            <>
              {' · '}
              <span className="mono">{fmt(peak)}</span> bar peak
            </>
          ) : null}
          {' · '}
          {formatTemp(p.profile.brewTempC, tempUnit)}
        </div>
      </div>
      <div className="fellow-row-actions">
        {p.active ? null : (
          <button
            className="btn btn-sm"
            aria-disabled={activating}
            aria-busy={activating}
            onClick={makeActive}
          >
            {activating ? 'Making active…' : 'Make active'}
          </button>
        )}
        <button ref={importButton} className="btn btn-sm" disabled={importing} onClick={onImport}>
          {importing ? 'Importing…' : 'Import'}
        </button>
      </div>
    </div>
  );
}

// Opens on the first non-empty folder, the user's own first.
function RemoteProfiles({
  list,
  importing,
  onImport,
  activating,
  onMakeActive,
}: {
  list: RemoteProfile[];
  importing: string | null;
  onImport: (p: RemoteProfile) => void;
  activating: string | null;
  onMakeActive: (p: RemoteProfile) => Promise<boolean>;
}) {
  const tabs: Tab<Folder>[] = FOLDERS.map((f) => {
    const inFolder = list.filter((p) => f.origins.includes(p.origin));
    return {
      value: f.value,
      label: f.label,
      count: inFolder.length,
      content: inFolder.length ? (
        <div className="fellow-rows">
          {inFolder.map((p) => (
            <RemoteProfileRow
              key={p.remoteId}
              profile={p}
              importing={importing === p.remoteId}
              onImport={() => onImport(p)}
              activating={activating === p.remoteId}
              onMakeActive={() => onMakeActive(p)}
            />
          ))}
        </div>
      ) : (
        <Empty title={f.empty} />
      ),
    };
  });
  const first = tabs.find((t) => t.count)?.value;
  const activeName = list.find((p) => p.active)?.name;

  return (
    <div className="stack">
      <p className="small dim fellow-note">
        Importing copies a profile onto your shelf. Fellow's own profiles are read-only — editing
        one and sending it back saves a new profile in your custom folder rather than overwriting
        the original. Making a profile active selects it on the machine.
      </p>
      <p className="sr-only" role="status">
        {activeName ? `${activeName} is active` : ''}
      </p>
      <Tabs label="Profile folders" tabs={tabs} defaultValue={first} />
    </div>
  );
}

export default function Fellow() {
  const status = useApi<FellowConnectionStatus>('/fellow/status');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Both wait for Fellow to end the session, which can take a few seconds.
  const [leaving, setLeaving] = useState<'disconnect' | 'off' | null>(null);
  const [remote, setRemote] = useState<{ device: FellowDevice; list: RemoteProfile[] } | null>(
    null,
  );
  const [loading, setLoading] = useState<string | null>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const [activating, setActivating] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const { user } = useAuth();
  const [noteHidden, setNoteHidden] = useState(() => noteDismissedBy(user?.id));
  const heading = useRef<HTMLHeadingElement>(null);
  const navigate = useNavigate();

  function dismissNote() {
    setNoteHidden(true);
    rememberNoteDismissed(user?.id, true);
    // The focused button unmounts; without this, focus falls back to the top of the document.
    heading.current?.focus();
  }

  // A fresh opt-in means the user is reading the terms again, so the note comes back.
  function optedIn() {
    setNoteHidden(false);
    rememberNoteDismissed(user?.id, false);
    void status.reload();
  }

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/fellow/connect', { method: 'POST', body: { email, password } });
      setPassword('');
      void status.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setLeaving('disconnect');
    try {
      await api('/fellow/disconnect', { method: 'POST' });
      void status.reload();
    } finally {
      setLeaving(null);
    }
  }

  async function turnOff() {
    setLeaving('off');
    try {
      await api('/fellow/opt-out', { method: 'POST' });
      setRemote(null);
      void status.reload();
    } finally {
      setLeaving(null);
    }
  }

  async function loadProfiles(device: FellowDevice) {
    if (loading === device.id) return;
    setFlash(null);
    setLoading(device.id);
    try {
      const list = await api<RemoteProfile[]>(`/fellow/devices/${device.id}/profiles/parsed`);
      setRemote({ device, list });
    } catch (err) {
      if (isExpiredError(err)) {
        void status.reload();
        return;
      }
      setFlash((err as Error).message);
    } finally {
      setLoading(null);
    }
  }

  async function importProfile(deviceId: string, p: RemoteProfile) {
    setImporting(p.remoteId);
    try {
      const saved = await api<{ id: string }>(`/fellow/import/${deviceId}/${p.remoteId}`, {
        method: 'POST',
      });
      navigate(`/profiles/${saved.id}`);
    } catch (err) {
      if (isExpiredError(err)) {
        setRemote(null);
        void status.reload();
        return;
      }
      setFlash((err as Error).message);
    } finally {
      setImporting(null);
    }
  }

  async function makeActive(deviceId: string, p: RemoteProfile): Promise<boolean> {
    if (activating) return false;
    setFlash(null);
    setActivating(p.remoteId);
    try {
      await setActiveProfile(deviceId, p.remoteId);
      // Fellow's own profiles share ids across machines, so another machine's list MUST NOT change.
      setRemote((shown) =>
        shown?.device.id === deviceId
          ? {
              ...shown,
              list: shown.list.map((q) => ({ ...q, active: q.remoteId === p.remoteId })),
            }
          : shown,
      );
      return true;
    } catch (err) {
      if (isExpiredError(err)) {
        setRemote(null);
        void status.reload();
        return false;
      }
      setFlash((err as Error).message);
      return false;
    } finally {
      setActivating(null);
    }
  }

  const s = status.data;
  const note = s?.optedIn && !noteHidden ? s.warning : undefined;

  return (
    <div className="fellow">
      <div className="page-head">
        <h1 ref={heading} tabIndex={-1}>
          Fellow integration
        </h1>
        <p>
          Connect the account your ES1 is paired with if you'd like to import profiles from it, or
          push profiles to it from the editor. Your password is passed through to Fellow but is{' '}
          <em>never</em> stored — only the sign-in tokens Fellow returns are, encrypted. Mousetail
          renews them as needed, so it can act on your Fellow account until you disconnect, which
          revokes and deletes them.
        </p>
        {s && !note ? (
          <p className="small faint">
            Mousetail is an independent project, not affiliated with or endorsed by Fellow.
          </p>
        ) : null}
      </div>

      {s && !s.optedIn ? <OptInGate onEnabled={optedIn} /> : null}

      {note ? (
        <section className="fellow-warning" aria-labelledby="fellow-warning-title">
          <div className="note-head">
            <span className="note-mark" aria-hidden="true">
              <TriangleAlert size={16} strokeWidth={2.25} />
            </span>
            <div>
              <p className="note-eyebrow">Experimental</p>
              <h2 id="fellow-warning-title">A note on Fellow integration</h2>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-icon fellow-warning-dismiss"
              onClick={dismissNote}
              aria-label="Dismiss note"
              title="Dismiss"
            >
              <X aria-hidden="true" />
            </button>
          </div>
          <p className="note-reason">{note}</p>
          <p className="note-reason">
            This integration relies on Fellow's non-public API and is not affiliated with, endorsed
            by or officially supported by Fellow. While safeguards are in place, the integration
            remains experimental and may be affected by future API changes.
          </p>
        </section>
      ) : null}

      {!s?.optedIn ? null : s.connected ? (
        <>
          {s.expired && s.email ? (
            <ReconnectCard
              email={s.email}
              onReconnected={() => {
                setFlash(null);
                void status.reload();
              }}
            />
          ) : null}
          <section className="card">
            <div className="card-head">
              <div>
                <h2>Devices</h2>
                <div className="small dim mt-1">
                  Connected as <span className="mono">{s.email}</span>
                </div>
              </div>
              <button
                className="btn btn-danger btn-sm"
                onClick={disconnect}
                disabled={leaving !== null}
              >
                {leaving === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}
              </button>
            </div>
            {s.devices.length ? (
              <div className="fellow-rows">
                {s.devices.map((d) => (
                  <div key={d.id} className="fellow-row">
                    <div className="fellow-device min-w-0">
                      <span className="fellow-device-icon" aria-hidden="true">
                        {d.supportsEspressoProfiles ? (
                          <EspressoMachineIcon size={22} />
                        ) : (
                          <Coffee size={22} />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="row-wrap tight">
                          <span className="item-title">{d.displayName}</span>
                          <span className={`tag ${d.supportsEspressoProfiles ? 'good' : ''}`}>
                            {d.supportsEspressoProfiles
                              ? 'espresso profiles'
                              : 'not an espresso machine'}
                          </span>
                        </div>
                        <DeviceMeta device={d} />
                      </div>
                    </div>
                    <div className="fellow-row-actions">
                      {d.supportsEspressoProfiles && !s.expired ? (
                        <button
                          className="btn btn-sm"
                          // Not disabled: that drops focus, and the dialog gives it back here on close.
                          aria-disabled={loading === d.id || undefined}
                          aria-busy={loading === d.id}
                          onClick={() => loadProfiles(d)}
                        >
                          {loading === d.id ? 'Loading…' : 'Profiles on this machine'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <Empty title="No devices on that account" />
            )}
          </section>

          {flash && !remote ? <Banner kind="bad">{flash}</Banner> : null}

          <AnimatePresence>
            {remote ? (
              <Modal
                // Per machine, so reopening during exit can't revive the last dialog and tab.
                key={remote.device.id}
                title={`Profiles on ${remote.device.displayName}`}
                onClose={() => {
                  setRemote(null);
                  setFlash(null);
                }}
              >
                {flash ? <Banner kind="bad">{flash}</Banner> : null}
                <RemoteProfiles
                  list={remote.list}
                  importing={importing}
                  onImport={(p) => importProfile(remote.device.id, p)}
                  activating={activating}
                  onMakeActive={(p) => makeActive(remote.device.id, p)}
                />
              </Modal>
            ) : null}
          </AnimatePresence>
        </>
      ) : (
        <section className="card">
          <div className="card-head">
            <h2>Connect</h2>
          </div>
          <p className="small dim fellow-note">
            First, pair your ES1 with the Fellow app — Fellow's{' '}
            <a
              href="https://fellowproducts.com/pages/app"
              target="_blank"
              rel="noopener noreferrer"
              className="link"
            >
              setup steps
            </a>{' '}
            are in the FAQ on that page, under connecting your device. Then sign in here with the
            same email and password.
          </p>
          <form onSubmit={connect} className="stack fellow-form">
            <Field label="Fellow email">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </Field>
            <Field label="Fellow password">
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </Field>
            {error ? <Banner kind="bad">{error}</Banner> : null}
            <div>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Connecting…' : 'Connect'}
              </button>
            </div>
          </form>
        </section>
      )}

      {s?.optedIn ? (
        <section className="card fellow-off">
          <div>
            <h3>Turn off the Fellow integration</h3>
            <p className="small dim">
              Signs Mousetail out of your Fellow account and deletes the stored sign-in tokens. You
              stay signed in to the Fellow app, profiles already on your machine stay there, and you
              can turn this back on at any time.
            </p>
          </div>
          <button className="btn btn-danger btn-sm" onClick={turnOff} disabled={leaving !== null}>
            {leaving === 'off' ? 'Turning off…' : 'Turn off'}
          </button>
        </section>
      ) : null}
    </div>
  );
}
