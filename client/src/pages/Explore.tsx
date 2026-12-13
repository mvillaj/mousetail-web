import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, useReducedMotion, type Variants } from 'motion/react';
import * as m from 'motion/react-m';
import { Send } from 'lucide-react';
import {
  FELLOW_SESSION_EXPIRED,
  type BrewProfileRecord,
  type Coffee,
  type FellowConnectionStatus,
  type FellowDevice,
} from '@brewlab/shared';
import { api, ApiError, useApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useMachines } from '../lib/machines';
import { Banner, Empty, Modal, Segmented, Skeleton, Working } from '../components/ui';
import BrewLink from '../components/BrewLink';
import Tooltip from '../components/Tooltip';
import { Copy as CopyIcon, SendHorizontal, type NavIcon } from '../components/NavIcons';
import { SendResult, SendSteps, type SendOutcome } from '../components/SendFlow';
import CoffeeCard, { EAGER_CARDS } from '../components/CoffeeCard';
import Toggle from '../components/Toggle';
import { ProfileCurve } from '../components/charts';
import { ROAST_LEVELS, tempF } from '../lib/format';
import { totalDurationS, yieldG } from '@brewlab/shared';

// Lucide's eye. Turning it on, it blinks and a slash draws across; off, the slash draws back out.
const slash: Variants = {
  open: { pathLength: 0, opacity: 0, transition: { duration: 0.2, ease: 'easeIn' } },
  shut: { pathLength: 1, opacity: 1, transition: { duration: 0.25, ease: 'easeOut', delay: 0.15 } },
};
// Reduced motion: the slash snaps. The blink's CSS stops itself.
const slashSnap: Variants = {
  open: { pathLength: 0, opacity: 0, transition: { duration: 0 } },
  shut: { pathLength: 1, opacity: 1, transition: { duration: 0 } },
};

function HideEye({ hidden }: { hidden: boolean }) {
  const reduce = useReducedMotion();
  // Counts changes since mount, so it blinks on a toggle but not when it comes back from another tab.
  // Motion's initial={false} still plays keyframes on mount, hence CSS.
  const [seen, setSeen] = useState(hidden);
  const [blinks, setBlinks] = useState(0);
  if (hidden !== seen) {
    setSeen(hidden);
    setBlinks(blinks + 1);
  }
  return (
    <m.svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      initial={false}
      animate={hidden ? 'shut' : 'open'}
    >
      {/* A new key restarts the animation. */}
      <g key={blinks} className={blinks ? 'eye-blink' : undefined}>
        <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
        <circle cx="12" cy="12" r="3" />
      </g>
      <m.path d="m2 2 20 20" variants={reduce ? slashSnap : slash} />
    </m.svg>
  );
}

// An icon button whose icon plays while hovered or focused; the tooltip and label name it.
function CardAction({
  label,
  icon: Icon,
  primary = false,
  onClick,
}: {
  label: string;
  icon: NavIcon;
  primary?: boolean;
  onClick: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <Tooltip content={label}>
      <button
        className={`btn btn-icon${primary ? ' btn-primary' : ''}`}
        aria-label={label}
        onClick={onClick}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        <Icon animate={hovered || focused} />
      </button>
    </Tooltip>
  );
}

// Getting someone's profile onto your machine: sent through the integration, or loaded from its brew.link.
// The send walks the same three steps as Send to Fellow on the profile page.
type GetStep =
  | { step: 'confirm' }
  | { step: 'sending' }
  | { step: 'done'; result: SendOutcome; copyId: string | null; expired: boolean }
  | { step: 'link' };

function GetProfileDialog({
  profile,
  machine,
  signedIn,
  savedCopy,
  onCopied,
  onClose,
}: {
  profile: BrewProfileRecord;
  // The machine a push goes to. Null without a working Fellow connection.
  machine: FellowDevice | null;
  signedIn: boolean;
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
      const res = await api<{ message: string }>(`/fellow/push/${copyId}`, {
        method: 'POST',
        body: { deviceId: machine?.id },
      });
      setFlow({
        step: 'done',
        result: { ok: true, message: `${res.message} A copy is in your profiles.` },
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
              {signedIn ? (
                copy.state === 'saved' ? (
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
                )
              ) : null}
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

export default function Explore() {
  const { user } = useAuth();
  const { capabilities } = useMachines();
  // Shared profiles are only browsable if you own something that could run one.
  const canProfile = capabilities.profiling !== 'none';
  const [tab, setTab] = useState<'coffees' | 'profiles'>('coffees');
  // Losing the capability on the profiles tab falls back to coffees.
  const activeTab = canProfile ? tab : 'coffees';
  const [q, setQ] = useState('');
  const [roast, setRoast] = useState('');
  const [hideMine, setHideMine] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [getting, setGetting] = useState<BrewProfileRecord | null>(null);
  // Copies made from the dialog, by shared profile, so a retry sends the same copy.
  const [copies, setCopies] = useState<Record<string, string>>({});

  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (roast) params.set('roast', roast);
  if (hideMine) params.set('hideMine', '1');
  const coffees = useApi<Coffee[]>(`/coffees/public?${params}`);
  const profiles = useApi<BrewProfileRecord[]>(canProfile ? '/profiles/public' : null);
  const fellow = useApi<FellowConnectionStatus>(user && canProfile ? '/fellow/status' : null);
  // The server's default target: the first machine that takes espresso profiles.
  const machine =
    fellow.data?.optedIn && fellow.data.connected && !fellow.data.expired
      ? (fellow.data.devices.find((d) => d.supportsEspressoProfiles) ?? null)
      : null;

  async function cloneCoffee(c: Coffee) {
    await api(`/coffees/${c.id}/clone`, { method: 'POST' });
    setFlash(`"${c.name}" is on your shelf.`);
  }

  async function cloneProfile(p: BrewProfileRecord) {
    await api(`/profiles/${p.id}/clone`, { method: 'POST' });
    setFlash(`"${p.name}" copied into your profiles.`);
  }

  return (
    <>
      <div className="page-head">
        <h1>Explore</h1>
        <p>
          {canProfile ? 'Coffees and profiles' : 'Coffees'} other people have published. Clone
          anything onto your own shelf.
        </p>
      </div>

      <div className="row-wrap mb-4">
        {canProfile ? (
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'coffees', label: 'Coffees' },
              { value: 'profiles', label: 'Profiles' },
            ]}
          />
        ) : null}
        {activeTab === 'coffees' ? (
          <>
            {user ? (
              <Toggle pressed={hideMine} onPressedChange={setHideMine}>
                <HideEye hidden={hideMine} />
                Hide mine
              </Toggle>
            ) : null}
            <input
              className="max-w-md"
              placeholder="Search roaster, origin, varietal…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select className="max-w-sm" value={roast} onChange={(e) => setRoast(e.target.value)}>
              <option value="">Any roast level</option>
              {ROAST_LEVELS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </>
        ) : null}
      </div>

      {flash ? (
        <div className="mb-4">
          <Banner kind="good">{flash}</Banner>
        </div>
      ) : null}

      {activeTab === 'coffees' ? (
        coffees.data == null ? (
          coffees.error ? (
            <Banner kind="bad">Couldn't load published coffees: {coffees.error}</Banner>
          ) : (
            <Skeleton label="Loading coffees" className="card" />
          )
        ) : coffees.data.length ? (
          <div className="grid grid-2 shelf-grid">
            {coffees.data.map((c, i) => (
              <CoffeeCard
                key={c.id}
                coffee={c}
                eager={i < EAGER_CARDS}
                byline
                action={
                  c.ownerId === user?.id ? null : (
                    <button className="btn btn-sm" onClick={() => cloneCoffee(c)}>
                      Clone
                    </button>
                  )
                }
              />
            ))}
          </div>
        ) : (
          <Empty title="Nothing published yet">
            Publish one of your own coffees to get this started.
          </Empty>
        )
      ) : profiles.data == null ? (
        profiles.error ? (
          <Banner kind="bad">Couldn't load shared profiles: {profiles.error}</Banner>
        ) : (
          <Skeleton label="Loading profiles" className="card" />
        )
      ) : profiles.data.length ? (
        <div className="grid grid-2">
          {profiles.data.map((p) => (
            <div key={p.id} className="card">
              <div className="spread align-start mb-2">
                <div className="grow min-w-0">
                  <Link className="item-title card-title" to={`/profiles/${p.id}`}>
                    {p.name}
                  </Link>
                  <div className="small faint">by {p.ownerName}</div>
                </div>
                {p.userId === user?.id ? null : (
                  <div className="card-actions">
                    {machine || p.shareLink ? (
                      <CardAction
                        label="Get profile"
                        icon={SendHorizontal}
                        primary
                        onClick={() => setGetting(p)}
                      />
                    ) : null}
                    <CardAction label="Clone" icon={CopyIcon} onClick={() => cloneProfile(p)} />
                  </div>
                )}
              </div>
              <ProfileCurve profile={p.profile} height={150} />
              <div className="row-wrap small mt-2">
                <span className="tag mono">{tempF(p.profile.brewTempC)}</span>
                <span className="tag mono">
                  {p.profile.doseG} → {yieldG(p.profile)} g
                </span>
                <span className="tag mono">1:{p.profile.ratio}</span>
                <span className="tag mono">{totalDurationS(p.profile)}s</span>
                <span className="tag">{p.profile.stages.length} stages</span>
              </div>
              {p.description ? <p className="small dim mb-0">{p.description}</p> : null}
            </div>
          ))}
        </div>
      ) : (
        <Empty title="No shared profiles yet" />
      )}

      <AnimatePresence>
        {getting ? (
          <GetProfileDialog
            key={getting.id}
            profile={getting}
            machine={machine}
            signedIn={Boolean(user)}
            savedCopy={copies[getting.id] ?? null}
            onCopied={(copyId) => setCopies((c) => ({ ...c, [getting.id]: copyId }))}
            onClose={() => setGetting(null)}
          />
        ) : null}
      </AnimatePresence>
    </>
  );
}
