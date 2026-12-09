import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { ArrowDown, ArrowUp, CircleX, Copy, Plus, Send, Sparkles, X } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  DEFAULT_TRANSITION,
  FELLOW_NAME_TAKEN,
  FELLOW_SESSION_EXPIRED,
  ES1_LIMITS,
  RANGE_NOTES,
  buildStages,
  makeStage,
  splitStages,
  totalDurationS,
  yieldG,
  type BrewProfileRecord,
  type Es1Profile,
  type FlavorGoal,
  type Es1Shot,
  type FellowConnectionStatus,
  type InfusionStep,
  type PreInfusionStep,
  type RampDownStep,
  type Transition,
} from '@brewlab/shared';
import { api, ApiError, useApi } from '../lib/api';
import { useDelayPassed } from '../hooks/useDelayPassed';
import { useLeaveGuard } from '../hooks/useLeaveGuard';
import { useElapsed } from '../hooks/useElapsed';
import { isSuggestionState, requestSuggestion } from '../hooks/useSuggestProfile';
import { Banner, Field, fitNumber, Modal, NumberInput, Segmented, Working } from '../components/ui';
import { useToast } from '../components/Toast';
import {
  ProfileCurve,
  ProfileShape,
  STAGE_COLOUR,
  STAGE_NAME,
  curveBarFraction,
  timeTicks,
} from '../components/charts';
import { fmt, fToC, roundF } from '../lib/format';
import { motionReady } from '../lib/motion';

const BLANK: Es1Profile = {
  id: 'new',
  name: 'New profile',
  description: '',
  doseG: 18,
  ratio: 2,
  brewTempC: 93,
  transition: DEFAULT_TRANSITION,
  decliningTemp: false,
  stages: [makeStage('preinfusion'), makeStage('infusion'), makeStage('rampdown')],
};

const DECLINING_TEMP_OPTIONS = [
  { value: 'off', label: 'Off' },
  { value: 'on', label: 'On' },
] as const;

const GOAL_OPTIONS: readonly { value: FlavorGoal; label: string }[] = [
  { value: 'clarity', label: 'Clarity' },
  { value: 'sweetness', label: 'Sweetness' },
  { value: 'body', label: 'Body' },
];

const TRANSITION_OPTIONS: readonly { value: Transition; label: string }[] = [
  { value: 'smooth', label: 'Smooth' },
  { value: 'fast', label: 'Fast' },
];

// What /fellow/push answers, whether Fellow took the profile or not.
interface PushResult {
  ok: boolean;
  message: string;
  warnings?: string[];
  // FELLOW_SESSION_EXPIRED when Fellow refused the stored token; FELLOW_NAME_TAKEN when the machine has the name.
  code?: string;
}

// The send dialog walks these in order; `done` holds what Fellow answered.
type SendFlow =
  | { step: 'confirm' }
  // `savesFirst` keeps the confirm step's copy on screen while saving clears `edited`.
  | { step: 'sending'; savesFirst: boolean }
  | { step: 'done'; title: string; result: PushResult };

const doneWith = (result: PushResult): SendFlow => ({
  step: 'done',
  title: result.ok ? 'Sent' : result.code === FELLOW_NAME_TAKEN ? 'Not sent' : 'Fellow said no',
  result,
});
const SEND_STEPS = [
  { step: 'confirm', label: 'Confirm' },
  { step: 'sending', label: 'Send' },
  { step: 'done', label: 'Done' },
] as const;

function SendSteps({ flow }: { flow: SendFlow }) {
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

const EASE_OUT_QUINT = [0.22, 1, 0.36, 1] as const;

// The tint opens as a circle from the icon, the message rises after it, and a success draws its check.
function SendResult({ result }: { result: PushResult }) {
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
        <SentMark draw={move} />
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

// Lucide's circle-check, drawn in: the ring, then the tick.
function SentMark({ draw }: { draw: boolean }) {
  return (
    <m.svg
      className="send-mark"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      initial={draw ? { scale: 0.8 } : false}
      animate={{ scale: 1 }}
      transition={{ duration: 0.5, ease: EASE_OUT_QUINT }}
    >
      <m.circle
        cx={12}
        cy={12}
        r={10}
        transform="rotate(-90 12 12)"
        initial={draw ? { pathLength: 0 } : false}
        animate={{ pathLength: 1 }}
        transition={{ delay: 0.1, duration: 0.45, ease: 'easeOut' }}
      />
      <m.path
        d="m9 12 2 2 4-4"
        initial={draw ? { pathLength: 0, opacity: 0 } : false}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ delay: 0.45, duration: 0.3, ease: 'easeOut' }}
      />
    </m.svg>
  );
}

// Stages compared as the editor writes them, so a phase toggled off and on is no change.
const snapshotOf = (profile: Es1Profile, description: string, isPublic: boolean) =>
  JSON.stringify({
    profile: { ...profile, stages: buildStages(splitStages(profile.stages)) },
    description,
    isPublic,
  });

// A ramp down never climbs: returns the fitted shot and its old end, or null if already fine.
function fitRampDown(shot: Es1Shot): { shot: Es1Shot; from: number; was: number } | null {
  const from = shot.infusions.at(-1)?.pressureBar;
  const ramp = shot.rampDown;
  if (!ramp || from === undefined || ramp.endPressureBar <= from) return null;
  return {
    shot: { ...shot, rampDown: { ...ramp, endPressureBar: from } },
    from,
    was: ramp.endPressureBar,
  };
}

function newId(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export default function ProfileEditor() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  // A suggestion arrives in router state, so it is a real draft until saved.
  const routeState: unknown = useLocation().state;
  const draft = isSuggestionState(routeState) ? routeState : null;
  const isNew = !id;

  const record = useApi<BrewProfileRecord>(id ? `/profiles/${id}` : null);
  const fellow = useApi<FellowConnectionStatus>('/fellow/status');

  const [profile, setProfile] = useState<Es1Profile>(draft?.draft ?? BLANK);
  const [isPublic, setIsPublic] = useState(false);
  const [description, setDescription] = useState(draft?.draft.description ?? '');
  // The shell remounts per address, so a newly created profile's page is told it was saved.
  const [status, setStatus] = useState<{ kind: 'good' | 'bad' | 'info'; text: string } | null>(
    typeof routeState === 'object' && routeState !== null && 'justSaved' in routeState
      ? { kind: 'good', text: 'Saved.' }
      : null,
  );
  const [sendFlow, setSendFlow] = useState<SendFlow | null>(null);
  // The result replaces the focused Send button, so focus moves to what to do next.
  const doneActions = useRef<HTMLDivElement>(null);
  const sendStep = sendFlow?.step;
  useEffect(() => {
    if (sendStep === 'done') doneActions.current?.querySelector<HTMLElement>('a, button')?.focus();
  }, [sendStep]);
  const [busy, setBusy] = useState(false);
  const [redesigning, setRedesigning] = useState<FlavorGoal | null>(null);
  const redesigningFor = useElapsed(redesigning != null);
  // Until loaded, the form holds the blank template; drawing it would flash the wrong curve.
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const loadingPassed = useDelayPassed();
  // New profiles and suggestions start clean, so only the person's edits count as unsaved.
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    snapshotOf(draft?.draft ?? BLANK, draft?.draft.description ?? '', false),
  );
  const snapshot = useMemo(
    () => snapshotOf(profile, description, isPublic),
    [profile, description, isPublic],
  );
  const edited = snapshot !== savedSnapshot;
  // Read after a redesign's wait, to see whether the person edited meanwhile.
  const latestSnapshot = useRef(snapshot);
  useEffect(() => {
    latestSnapshot.current = snapshot;
  }, [snapshot]);
  // Leaving mid-redesign drops the answer, so it can't navigate from wherever the person went.
  const redesignRequest = useRef<AbortController | null>(null);
  useEffect(() => () => redesignRequest.current?.abort(), []);
  useLeaveGuard(edited, 'Leave without saving? Your changes to this profile will be lost.');

  // Anything not from our own custom folder is written as new, so the button says so.
  const origin = record.data?.origin ?? 'local';
  const clonesOnPush = origin === 'factory' || origin === 'drop';
  // Sending is opt-in per user. Until then the editor says nothing about Fellow.
  const fellowOn = fellow.data?.optedIn === true;

  useEffect(() => {
    if (record.data) {
      setProfile(record.data.profile);
      setIsPublic(record.data.isPublic);
      setDescription(record.data.description ?? '');
      setSavedSnapshot(
        snapshotOf(record.data.profile, record.data.description ?? '', record.data.isPublic),
      );
      setLoadedId(record.data.id);
    }
  }, [record.data]);

  const total = totalDurationS(profile);
  const overLimit = total > ES1_LIMITS.totalDurationS.max;

  function patch(p: Partial<Es1Profile>) {
    setProfile((prev) => ({ ...prev, ...p }));
  }

  // Edits go through buildStages, so stages stay in run order and the ramp starts where the last infusion ends.
  const shot = splitStages(profile.stages);

  // Typing the last step's pressure waits for blur, so "6.5" isn't cut at "6".
  function setShot(next: Es1Shot, fitRamp = true) {
    const fit = fitRamp ? fitRampDown(next) : null;
    if (fit) sayRampFitted(fit);
    setProfile((prev) => ({ ...prev, stages: buildStages(fit?.shot ?? next) }));
  }

  function sayRampFitted({ from, was }: { from: number; was: number }) {
    toast({
      title: `Ramp-down end set to ${fmt(from)} bar`,
      description: `It ended at ${fmt(was)} bar, above where the last step now ends. A ramp down only falls.`,
    });
  }

  // The machine runs a fixed number of stages, pre-infusion and ramp down included.
  const stagesLeft = ES1_LIMITS.stages.max - profile.stages.length;
  const fullNote = `The ES1 runs up to ${ES1_LIMITS.stages.max} phases in a shot.`;

  // An off phase keeps its values, so toggling it back restores them and is no change.
  const [parked, setParked] = useState<{ pre?: PreInfusionStep; ramp?: RampDownStep }>({});

  function togglePreInfusion(on: boolean) {
    if (!on && shot.preInfusion) setParked((p) => ({ ...p, pre: shot.preInfusion! }));
    setShot({
      ...shot,
      preInfusion: on
        ? (parked.pre ?? { id: newId('pre'), durationS: 5, pressureBar: 3, flowLimitMlS: 4.5 })
        : null,
    });
  }

  function patchPre(changes: Partial<PreInfusionStep>) {
    if (!shot.preInfusion) return;
    setShot({ ...shot, preInfusion: { ...shot.preInfusion, ...changes } });
  }

  function toggleRampDown(on: boolean) {
    if (!on && shot.rampDown) setParked((p) => ({ ...p, ramp: shot.rampDown! }));
    const next: Es1Shot = {
      ...shot,
      rampDown: on
        ? (parked.ramp ?? {
            id: newId('rmp'),
            durationS: 5,
            // Somewhere below where the shot currently ends, so the default ramps.
            endPressureBar: Math.max(
              ES1_LIMITS.pressureBar.min,
              Math.round(((shot.infusions.at(-1)?.pressureBar ?? 9) - 3) * 10) / 10,
            ),
          })
        : null,
    };
    // Quietly: the toast would describe a phase that wasn't on screen.
    setShot(fitRampDown(next)?.shot ?? next, false);
  }

  function patchRamp(changes: Partial<RampDownStep>) {
    if (!shot.rampDown) return;
    setShot({ ...shot, rampDown: { ...shot.rampDown, ...changes } });
  }

  function addInfusion() {
    const last = shot.infusions.at(-1);
    setShot({
      ...shot,
      infusions: [
        ...shot.infusions,
        // Steps usually descend, so offer the next one a bar lower.
        {
          id: newId('inf'),
          durationS: last?.durationS ?? 22,
          pressureBar: Math.max(ES1_LIMITS.pressureBar.min, (last?.pressureBar ?? 9) - 1),
        },
      ],
    });
  }

  function patchInfusion(index: number, changes: Partial<InfusionStep>, fitRamp = true) {
    setShot(
      {
        ...shot,
        infusions: shot.infusions.map((inf, i) => (i === index ? { ...inf, ...changes } : inf)),
      },
      fitRamp,
    );
  }

  const stepBar = {
    step: '0.1',
    min: ES1_LIMITS.pressureBar.min,
    max: ES1_LIMITS.pressureBar.max,
  };

  function removeInfusion(index: number) {
    if (shot.infusions.length <= 1) return;
    setShot({ ...shot, infusions: shot.infusions.filter((_, i) => i !== index) });
  }

  function duplicateInfusion(index: number) {
    if (stagesLeft <= 0) return;
    const copy = { ...shot.infusions[index], id: newId('inf') };
    const next = [...shot.infusions];
    next.splice(index + 1, 0, copy);
    setShot({ ...shot, infusions: next });
    setFocusKey(`seconds-${copy.id}`);
    setAnnouncement(`Step ${index + 1} duplicated as step ${index + 2}.`);
  }

  function moveInfusion(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= shot.infusions.length) return;
    const next = [...shot.infusions];
    [next[index], next[target]] = [next[target], next[index]];
    setShot({ ...shot, infusions: next });
    // Stay on the step that moved: its same arrow, or the other one at either end.
    const moved = next[target].id;
    const atEnd = target === 0 || target === next.length - 1;
    setFocusKey(
      atEnd ? `${delta < 0 ? 'down' : 'up'}-${moved}` : `${delta < 0 ? 'up' : 'down'}-${moved}`,
    );
    setAnnouncement(`Step ${index + 1} moved to ${target + 1}.`);
  }

  // Buttons that move or copy a row re-render it; put focus back where it was.
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    if (!focusKey) return;
    document.querySelector<HTMLElement>(`[data-focus="${focusKey}"]`)?.focus();
    setFocusKey(null);
  }, [focusKey, profile]);

  // The strip shows the profile's name and shape once the title has scrolled away.
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [titleGone, setTitleGone] = useState(false);
  useEffect(() => {
    const el = titleRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setTitleGone(!e.isIntersecting), {
      rootMargin: '-64px 0px 0px 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, [loadedId]);

  // Mirrors the server: only a profile Mousetail created is replaced in place.
  const replacesOnPush = origin === 'custom' && Boolean(record.data?.fellowProfileId);
  const pushTarget = clonesOnPush
    ? `Writes “${profile.name}” to your custom folder on Fellow as a new profile. Fellow’s original stays as it is.`
    : replacesOnPush
      ? `Replaces “${profile.name}” in your custom folder on Fellow with this version.`
      : `Adds “${profile.name}” to your custom folder on Fellow as a new profile.`;

  const fmtTotal = (seconds: number) => `${Math.round(seconds)}s`;

  // Say so in a toast, visible wherever the page is scrolled, so a value never changes silently.
  const toast = useToast();
  const adjustNote =
    (label: string, fmt: (n: number) => string, notes: { range?: string; step?: string } = {}) =>
    (typed: number, fitted: number, why: 'range' | 'step') =>
      toast({
        title: `${label} set to ${fmt(fitted)}`,
        description:
          why === 'range'
            ? `${fmt(typed)} is past what the ES1 takes.${notes.range ?? ''}`
            : (notes.step ?? `${fmt(typed)} falls between the steps the ES1 offers.`),
      });

  // Asks for the same coffee with another goal. Same address, so the new draft replaces the form in place.
  async function redesign(goal: FlavorGoal) {
    if (!draft || redesigning || goal === draft.flavorGoal) return;
    if (edited && !window.confirm('Replace your changes with a new suggestion?')) return;
    const controller = new AbortController();
    redesignRequest.current = controller;
    const before = latestSnapshot.current;
    setRedesigning(goal);
    setStatus(null);
    try {
      const next = await requestSuggestion(draft.coffeeId, goal, controller.signal);
      if (controller.signal.aborted) return;
      if (
        latestSnapshot.current !== before &&
        !window.confirm('You changed the profile while it was designing. Replace your changes?')
      ) {
        return;
      }
      const nextDescription = next.draft.description ?? '';
      setProfile(next.draft);
      setDescription(nextDescription);
      setSavedSnapshot(snapshotOf(next.draft, nextDescription, isPublic));
      navigate('/profiles/new', { replace: true, state: next });
    } catch (err) {
      if (!controller.signal.aborted) setStatus({ kind: 'bad', text: (err as Error).message });
    } finally {
      setRedesigning(null);
    }
  }

  // Saves what is on screen; the error says why when it wasn't.
  async function save(): Promise<{ saved: true } | { saved: false; error: string }> {
    setBusy(true);
    setStatus(null);
    // iOS keeps focus in the field on Save, so the blur-time fit may not have run.
    const fit = fitRampDown(shot);
    const toSave = fit ? { ...profile, stages: buildStages(fit.shot) } : profile;
    if (fit) {
      sayRampFitted(fit);
      setProfile(toSave);
    }
    const sent = snapshotOf(toSave, description, isPublic);
    try {
      const body = {
        name: toSave.name,
        description: description || null,
        isPublic,
        profile: toSave,
      };
      if (isNew) {
        const created = await api<BrewProfileRecord>('/profiles', { method: 'POST', body });
        // The form already holds what was saved, so there is nothing to wait for.
        setLoadedId(created.id);
        navigate(`/profiles/${created.id}`, { replace: true, state: { justSaved: true } });
      } else {
        await api(`/profiles/${id}`, { method: 'PATCH', body });
        await record.reload();
      }
      setSavedSnapshot(sent);
      setStatus({ kind: 'good', text: 'Saved.' });
      return { saved: true };
    } catch (err) {
      const error = (err as Error).message;
      setStatus({ kind: 'bad', text: `Not saved: ${error}` });
      return { saved: false, error };
    } finally {
      setBusy(false);
    }
  }

  // Fellow gets the saved record, never the form, so save first or "Sent" would be a lie.
  async function pushToFellow() {
    if (isNew) {
      setSendFlow(null);
      setStatus({ kind: 'bad', text: 'Save the profile first.' });
      return;
    }
    setSendFlow({ step: 'sending', savesFirst: edited });
    const saving = edited || fitRampDown(shot) ? await save() : null;
    if (saving && !saving.saved) {
      setSendFlow({
        step: 'done',
        title: 'Not sent',
        result: {
          ok: false,
          message: `Your changes weren’t saved, so nothing was sent. ${saving.error}`,
        },
      });
      return;
    }
    setBusy(true);
    try {
      const res = await api<PushResult>(`/fellow/push/${id}`, { method: 'POST', body: {} });
      setSendFlow(doneWith(res));
      await record.reload();
    } catch (err) {
      // A rejection still carries the warnings; keep them.
      const body = err instanceof ApiError ? (err.body as Partial<PushResult> | null) : null;
      setSendFlow(doneWith({ ...body, ok: false, message: (err as Error).message }));
    } finally {
      setBusy(false);
    }
  }

  if (!isNew && loadedId !== id) {
    if (record.error) return <Banner kind="bad">{record.error}</Banner>;
    return loadingPassed ? <p className="faint">Loading…</p> : null;
  }

  const sendLabel = clonesOnPush ? 'Save to Fellow as a copy' : 'Send to Fellow';
  const actions = (
    <div className="row profile-actions">
      {!isNew ? (
        <span className="profile-dirty" aria-live="polite">
          {edited ? 'Unsaved changes' : ''}
        </span>
      ) : null}
      {/* An untouched factory or Drop import would only send Fellow an identical copy. */}
      {fellowOn && !(clonesOnPush && record.data?.syncState === 'pushed' && !edited) ? (
        <button
          className="btn profile-send"
          onClick={() => setSendFlow({ step: 'confirm' })}
          disabled={busy || isNew || overLimit}
          aria-label={sendLabel}
          title={sendLabel}
        >
          <Send size={16} aria-hidden="true" />
          {/* Phones show just the icon: the bar has room for one word. */}
          <span className="profile-send-text">{sendLabel}</span>
        </button>
      ) : null}
      <button
        className="btn btn-primary"
        onClick={save}
        disabled={busy || overLimit || (!isNew && !edited)}
      >
        {busy ? 'Working…' : 'Save'}
      </button>
    </div>
  );

  const notices = (
    <>
      {/* "Saved." is only true until the next edit. */}
      {status && !(status.kind === 'good' && edited) ? (
        <div className="mb-4">
          <Banner kind={status.kind}>{status.text}</Banner>
        </div>
      ) : null}

      {draft ? (
        <section className="suggestion-note mb-4" aria-labelledby="suggestion-title">
          <div className="suggestion-body">
            <div className="note-head">
              <span className="note-mark" aria-hidden="true">
                <Sparkles size={16} strokeWidth={2.25} />
              </span>
              <div>
                <p className="note-eyebrow">Suggested starting point</p>
                <h2 id="suggestion-title">For {draft.coffeeName}</h2>
              </div>
            </div>
            <p className="note-reason">{draft.rationale}</p>
            <div className="suggestion-changes">
              <p className="note-eyebrow" id="suggestion-changes">
                Changed from the starting rules
              </p>
              {draft.changes.length ? (
                <ul aria-labelledby="suggestion-changes">
                  {draft.changes.map((change) => (
                    <li key={change}>{change}</li>
                  ))}
                </ul>
              ) : (
                <p>Nothing. The rules' curve already suits this coffee.</p>
              )}
            </div>
          </div>
          {/* What was suggested, which stays put while the form below changes. */}
          <div className="suggestion-numbers">
            <p className="note-eyebrow" id="suggestion-numbers">
              As suggested
            </p>
            <dl aria-labelledby="suggestion-numbers">
              <div>
                <dt>Temp</dt>
                <dd>
                  {roundF(draft.draft.brewTempC)}
                  <span className="unit">°F</span>
                </dd>
              </div>
              <div>
                <dt>Ratio</dt>
                <dd>
                  1:{draft.draft.ratio.toFixed(1)}
                  <span className="unit">{yieldG(draft.draft)} g out</span>
                </dd>
              </div>
              <div>
                <dt>Shot</dt>
                <dd>
                  {totalDurationS(draft.draft)}
                  <span className="unit">s</span>
                </dd>
              </div>
            </dl>
          </div>
          <fieldset className="suggestion-goal" disabled={redesigning != null}>
            <legend className="note-eyebrow">Aiming for</legend>
            <Segmented
              options={GOAL_OPTIONS}
              value={redesigning ?? draft.flavorGoal}
              onChange={(goal) => void redesign(goal)}
            />
            {redesigning ? <Working label="Designing" seconds={redesigningFor} /> : null}
          </fieldset>
          <p className="suggestion-foot">
            Nothing is saved yet. Change anything you disagree with, then Save. Pick another goal to
            design it again.
          </p>
        </section>
      ) : null}

      {fellowOn && clonesOnPush ? (
        <div className="mb-4">
          <Banner kind="info">
            This came off your machine as one of Fellow's own profiles, so it is read-only up there.
            Editing it here is fine — sending it back saves a separate copy in your custom folder
            and leaves the original alone.
          </Banner>
        </div>
      ) : null}

      {fellowOn && !fellow.data?.connected ? (
        <div className="mb-4 mt-1">
          <Banner kind="info">
            No Fellow account connected — <Link to="/fellow">connect one</Link> to send profiles to
            the machine.
          </Banner>
        </div>
      ) : null}
    </>
  );

  const brewFields = (
    <>
      <div className="grid fields-3">
        <Field label="Dose (g)">
          <NumberInput
            step={ES1_LIMITS.doseG.step}
            min={ES1_LIMITS.doseG.min}
            max={ES1_LIMITS.doseG.max}
            value={profile.doseG}
            onChange={(n) => patch({ doseG: n })}
            onAdjust={adjustNote('Dose', (n) => `${n} g`)}
          />
        </Field>
        <Field label="Ratio (1:x)" hint={`Yield ${yieldG(profile)} g`}>
          <NumberInput
            step={ES1_LIMITS.ratio.step}
            min={ES1_LIMITS.ratio.min}
            max={ES1_LIMITS.ratio.max}
            value={profile.ratio}
            onChange={(n) => patch({ ratio: n })}
            onAdjust={adjustNote('Ratio', (n) => `1:${n}`)}
          />
        </Field>
        <Field label="Temp (°F)" hint={RANGE_NOTES.tempC}>
          <NumberInput
            step="1"
            min={roundF(ES1_LIMITS.tempC.min)}
            max={roundF(ES1_LIMITS.tempC.max)}
            value={roundF(profile.brewTempC)}
            onChange={(n) => patch({ brewTempC: fToC(n) })}
            onAdjust={adjustNote('Temp', (n) => `${n} °F`, {
              range: ' Temperatures here are in Fahrenheit.',
              // The machine takes hundredths of a °C; whole °F is this editor's choice.
              step: 'Temperatures here are set in whole degrees Fahrenheit.',
            })}
          />
        </Field>
      </div>
      <div className="grid fields-2">
        <Field
          label="Declining temperature"
          hint="Lets the water cool through the shot instead of holding the brew temperature."
        >
          <Segmented
            options={DECLINING_TEMP_OPTIONS}
            value={profile.decliningTemp ? 'on' : 'off'}
            onChange={(v) => patch({ decliningTemp: v === 'on' })}
          />
        </Field>
        <Field
          label="Transitions"
          hint="How the machine moves from one phase's pressure to the next: eased, or straight away."
        >
          <Segmented
            options={TRANSITION_OPTIONS}
            value={profile.transition ?? DEFAULT_TRANSITION}
            onChange={(transition) => patch({ transition })}
          />
        </Field>
      </div>
    </>
  );

  // Where each stage starts and ends, as a share of the shot, by stage id.
  const spans = new Map<string, { from: number; to: number }>();
  {
    const T = Math.max(1, total);
    let t = 0;
    for (const st of profile.stages) {
      spans.set(st.id, { from: t / T, to: (t + st.durationS) / T });
      t += st.durationS;
    }
  }

  function phaseSpan(id: string, kind: Es1Profile['stages'][number]['kind'], text: string) {
    const at = spans.get(id);
    if (!at) return null;
    return (
      <div
        className="phase-span"
        style={{
          left: `${at.from * 100}%`,
          width: `${(at.to - at.from) * 100}%`,
          background: `color-mix(in oklab, ${STAGE_COLOUR[kind]} 32%, var(--surface))`,
        }}
      >
        {/* Room for a label only on a span wide enough to hold it. */}
        {at.to - at.from > 0.16 ? <span className="mono">{text}</span> : null}
      </div>
    );
  }

  const unit = (text: string) => (
    <span className="phase-unit" aria-hidden="true">
      {text}
    </span>
  );

  function phaseRows() {
    const pre = shot.preInfusion;
    const ramp = shot.rampDown;
    const last = shot.infusions.at(-1)?.pressureBar ?? ES1_LIMITS.pressureBar.max;
    let n = 0;
    return (
      <>
        <div className={`phase-row${pre ? '' : ' is-off'}`}>
          <div className="phase-gutter">
            <label className="phase-name checkbox">
              <input
                type="checkbox"
                checked={Boolean(pre)}
                disabled={!pre && stagesLeft <= 0}
                title={!pre && stagesLeft <= 0 ? fullNote : undefined}
                onChange={(e) => togglePreInfusion(e.target.checked)}
              />
              {/* The badge keeps its place when off, so the name never jumps. */}
              {pre ? (
                <span className="phase-num" style={{ background: STAGE_COLOUR.preinfusion }}>
                  {++n}
                </span>
              ) : (
                <span className="phase-num phase-num-off" aria-hidden="true" />
              )}
              <strong>{STAGE_NAME.preinfusion}</strong>
              {pre ? null : <span className="phase-from">off · wets the puck at low pressure</span>}
            </label>
            {pre ? (
              <div className="phase-inputs">
                <label className="phase-num-input">
                  <NumberInput
                    aria-label="Pre-infusion seconds"
                    min={ES1_LIMITS.preInfusion.durationS.min}
                    max={ES1_LIMITS.preInfusion.durationS.max}
                    value={pre.durationS}
                    onChange={(v) => patchPre({ durationS: v })}
                    onAdjust={adjustNote('Pre-infusion time', (v) => `${v} s`)}
                  />
                  {unit('s')}
                </label>
                <label className="phase-num-input">
                  <NumberInput
                    aria-label="Pre-infusion bar"
                    step={ES1_LIMITS.preInfusion.holdPressureBar.step}
                    min={ES1_LIMITS.preInfusion.holdPressureBar.min}
                    max={ES1_LIMITS.preInfusion.holdPressureBar.max}
                    value={pre.pressureBar}
                    onChange={(v) => patchPre({ pressureBar: v })}
                    onAdjust={adjustNote('Pre-infusion pressure', (v) => `${v} bar`)}
                  />
                  {unit('bar')}
                </label>
                <label className="phase-num-input">
                  <NumberInput
                    aria-label="Fill flow ml/s"
                    step="0.1"
                    min={ES1_LIMITS.preInfusion.fillFlowMlS.min}
                    max={ES1_LIMITS.preInfusion.fillFlowMlS.max}
                    value={pre.flowLimitMlS}
                    onChange={(v) => patchPre({ flowLimitMlS: v })}
                    onAdjust={adjustNote('Fill flow', (v) => `${v} ml/s`)}
                  />
                  {unit('ml/s')}
                </label>
              </div>
            ) : null}
          </div>
          <div className="phase-track">
            {pre
              ? phaseSpan(pre.id, 'preinfusion', `${pre.durationS} s · ${pre.pressureBar} bar`)
              : null}
          </div>
        </div>

        {shot.infusions.map((inf, i) => {
          const only = shot.infusions.length === 1;
          const step = i + 1;
          return (
            <div className="phase-row" key={inf.id}>
              <div className="phase-gutter">
                <div className="phase-name">
                  {/* Holds the checkbox's place, so badges and names line up. */}
                  <span className="phase-check-gap" aria-hidden="true" />
                  <span className="phase-num" style={{ background: STAGE_COLOUR.infusion }}>
                    {++n}
                  </span>
                  <strong>{STAGE_NAME.infusion}</strong>
                  {only ? null : <span className="phase-from">step {step}</span>}
                </div>
                <div className="phase-tools">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    data-focus={`up-${inf.id}`}
                    onClick={() => moveInfusion(i, -1)}
                    disabled={i === 0}
                    title="Move earlier"
                    aria-label={`Move step ${step} earlier`}
                  >
                    <ArrowUp aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    data-focus={`down-${inf.id}`}
                    onClick={() => moveInfusion(i, 1)}
                    disabled={i === shot.infusions.length - 1}
                    title="Move later"
                    aria-label={`Move step ${step} later`}
                  >
                    <ArrowDown aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => duplicateInfusion(i)}
                    disabled={stagesLeft <= 0}
                    title={stagesLeft <= 0 ? fullNote : 'Duplicate'}
                    aria-label={`Duplicate step ${step}`}
                  >
                    <Copy aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => removeInfusion(i)}
                    disabled={only}
                    title={only ? 'A shot needs at least one infusion' : 'Remove'}
                    aria-label={`Remove step ${step}`}
                  >
                    <X aria-hidden="true" />
                  </button>
                </div>
                <div className="phase-inputs">
                  <label className="phase-num-input">
                    <NumberInput
                      aria-label={only ? 'Infusion seconds' : `Step ${step} seconds`}
                      data-focus={`seconds-${inf.id}`}
                      min={ES1_LIMITS.stageDurationS.min}
                      max={ES1_LIMITS.stageDurationS.max}
                      value={inf.durationS}
                      onChange={(v) => patchInfusion(i, { durationS: v })}
                      onAdjust={adjustNote(`Step ${step} time`, (v) => `${v} s`)}
                    />
                    {unit('s')}
                  </label>
                  <label className="phase-num-input">
                    <NumberInput
                      aria-label={only ? 'Infusion bar' : `Step ${step} bar`}
                      {...stepBar}
                      value={inf.pressureBar}
                      onChange={(v) => patchInfusion(i, { pressureBar: v }, false)}
                      onBlur={(e) => {
                        // This render hasn't seen the field's own fit yet, so recompute it.
                        const typed = e.currentTarget.value.trim();
                        const bar =
                          typed !== '' && Number.isFinite(Number(typed))
                            ? fitNumber(Number(typed), stepBar)
                            : inf.pressureBar;
                        patchInfusion(i, { pressureBar: bar });
                      }}
                      onAdjust={adjustNote(`Step ${step} pressure`, (v) => `${v} bar`)}
                    />
                    {unit('bar')}
                  </label>
                </div>
              </div>
              <div className="phase-track">
                {phaseSpan(inf.id, 'infusion', `${inf.durationS} s · ${inf.pressureBar} bar`)}
              </div>
            </div>
          );
        })}

        <div className="phase-add">
          <button
            type="button"
            className="btn btn-sm"
            onClick={addInfusion}
            disabled={stagesLeft <= 0}
            title={stagesLeft <= 0 ? fullNote : undefined}
          >
            <Plus aria-hidden="true" />
            Add step
          </button>
          {stagesLeft <= 0 ? <span className="phase-from">{fullNote}</span> : null}
        </div>

        <div className={`phase-row${ramp ? '' : ' is-off'}`}>
          <div className="phase-gutter">
            <label className="phase-name checkbox">
              <input
                type="checkbox"
                checked={Boolean(ramp)}
                disabled={!ramp && stagesLeft <= 0}
                title={!ramp && stagesLeft <= 0 ? fullNote : undefined}
                onChange={(e) => toggleRampDown(e.target.checked)}
              />
              {ramp ? (
                <span
                  className="phase-num phase-num-dark"
                  style={{ background: STAGE_COLOUR.rampdown }}
                >
                  {++n}
                </span>
              ) : (
                <span className="phase-num phase-num-off" aria-hidden="true" />
              )}
              <strong>{STAGE_NAME.rampdown}</strong>
              <span className="phase-from">{ramp ? `from ${fmt(last)} bar` : 'off'}</span>
            </label>
            {ramp ? (
              <div className="phase-inputs">
                <label className="phase-num-input">
                  <NumberInput
                    aria-label="Ramp-down seconds"
                    min={ES1_LIMITS.stageDurationS.min}
                    max={ES1_LIMITS.stageDurationS.max}
                    value={ramp.durationS}
                    onChange={(v) => patchRamp({ durationS: v })}
                    onAdjust={adjustNote('Ramp-down time', (v) => `${v} s`)}
                  />
                  {unit('s')}
                </label>
                <label className="phase-num-input">
                  <NumberInput
                    aria-label="Ramp-down end bar"
                    step="0.1"
                    min={ES1_LIMITS.pressureBar.min}
                    max={last}
                    value={ramp.endPressureBar}
                    onChange={(v) => patchRamp({ endPressureBar: v })}
                    onAdjust={adjustNote('Ramp-down end pressure', (v) => `${v} bar`, {
                      range: ' A ramp down ends at or below where the last step ends.',
                    })}
                  />
                  {unit('bar')}
                </label>
              </div>
            ) : null}
          </div>
          <div className="phase-track">
            {ramp
              ? phaseSpan(
                  ramp.id,
                  'rampdown',
                  `${ramp.durationS} s · ${fmt(last)}→${ramp.endPressureBar}`,
                )
              : null}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="profile-editor">
        <div className="profile-strip" data-title-gone={titleGone || undefined}>
          <Link className="back small dim" to="/profiles">
            ← profiles
          </Link>
          <div className="profile-strip-what">
            <ProfileShape profile={profile} />
            <div className="profile-strip-text">
              <span className="profile-strip-name">{profile.name || 'Untitled'}</span>
              <span className="profile-strip-figures mono">
                {total} s · {profile.doseG}→{yieldG(profile)} g · {roundF(profile.brewTempC)} °F
              </span>
            </div>
          </div>
          {actions}
        </div>

        <Link className="back small dim profile-phone-back" to="/profiles">
          ← profiles
        </Link>

        {notices}

        <div className="profile-sheet">
          <h1 ref={titleRef}>{isNew && !profile.name ? 'New profile' : profile.name}</h1>
          {description ? <p className="profile-sheet-sub">{description}</p> : null}

          <section className="profile-section" aria-labelledby="profile-details">
            <div className="profile-section-head">
              <h2 id="profile-details">Details</h2>
            </div>
            <div className="grid profile-details">
              <Field label="Name">
                <input
                  value={profile.name}
                  onChange={(e) => patch({ name: e.target.value })}
                  maxLength={50}
                />
              </Field>
              <Field label="Description">
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="When you reach for this one."
                />
              </Field>
            </div>
            <label className="checkbox profile-publish">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
              />
              Publish to Explore so other people can clone it
            </label>
          </section>

          <section className="profile-section" aria-labelledby="profile-brew">
            <div className="profile-section-head">
              <h2 id="profile-brew">Brew</h2>
              <span className="profile-section-aside mono">
                {profile.doseG} g in · {yieldG(profile)} g out
              </span>
            </div>
            <div className="stack">{brewFields}</div>
          </section>

          <section className="profile-section" aria-labelledby="profile-phases">
            <div className="profile-section-head">
              <h2 id="profile-phases">Phases</h2>
              <span className="profile-section-aside mono">
                {fmtTotal(total)} total · peak{' '}
                {Math.max(...profile.stages.flatMap((s) => [s.pressureBar, s.endPressureBar]))} bar
              </span>
            </div>
            <p className="profile-hint">
              Optional pre-infusion, one or more flat infusion steps, an optional ramp down. A
              falling curve is made of successive steps, not a slope — that is how the machine
              expresses it.
            </p>

            <div className="phase-plot">
              <div className="phase-axis" aria-hidden="true">
                {[3, 6, 9].map((bar) => (
                  <span key={bar} style={{ top: `${curveBarFraction(bar) * 100}%` }}>
                    {bar}
                  </span>
                ))}
                <span className="phase-axis-unit" style={{ top: `${curveBarFraction(0) * 100}%` }}>
                  bar
                  {shot.preInfusion ? <em>ml/s</em> : null}
                </span>
              </div>
              <div className="phase-curve">
                <ProfileCurve profile={profile} bare />
                <div className="phase-ticks" aria-hidden="true">
                  {timeTicks(Math.max(1, total)).map((t) => (
                    <span
                      key={t}
                      className="mono"
                      style={{ left: `${(t / Math.max(1, total)) * 100}%` }}
                      data-edge={
                        t === 0 ? 'start' : t / Math.max(1, total) > 0.94 ? 'end' : undefined
                      }
                    >
                      {t}s
                    </span>
                  ))}
                </div>
              </div>

              {phaseRows()}
            </div>

            {overLimit ? (
              <div className="mt-3">
                <Banner kind="bad">
                  {total}s is longer than the {ES1_LIMITS.totalDurationS.max}s the machine will
                  accept.
                </Banner>
              </div>
            ) : null}
            <p className="profile-foot">
              {RANGE_NOTES.pressureBar} {RANGE_NOTES.preInfusion} The dashed line is the fill-flow
              limit, which only pre-infusion sets.
            </p>
            {/* Fellow doesn't say how fast the water cools, so the curve can't show it. */}
            {profile.decliningTemp ? (
              <p className="profile-foot">
                Declining temperature is on: the water starts at {roundF(profile.brewTempC)} °F and
                cools through the shot. Fellow doesn&rsquo;t publish how fast, so the curve
                doesn&rsquo;t draw it.
              </p>
            ) : null}
            <span className="sr-only" aria-live="polite">
              {announcement}
            </span>
          </section>
        </div>
      </div>

      <AnimatePresence>
        {sendFlow ? (
          <Modal
            key="send"
            title={
              sendFlow.step === 'confirm'
                ? clonesOnPush
                  ? 'Save a copy to Fellow?'
                  : 'Send to Fellow?'
                : sendFlow.step === 'sending'
                  ? 'Sending…'
                  : sendFlow.title
            }
            dismissible={sendFlow.step !== 'sending'}
            narrow
            onClose={() => setSendFlow(null)}
          >
            <div className="send-flow">
              {/* Present from the first step, so screen readers hear each change. */}
              <p className="sr-only" role="status">
                {sendFlow.step === 'sending'
                  ? 'Sending'
                  : sendFlow.step === 'done'
                    ? `${sendFlow.title}. ${sendFlow.result.message}`
                    : ''}
              </p>
              <SendSteps flow={sendFlow} />
              {sendFlow.step === 'done' ? (
                <>
                  <SendResult result={sendFlow.result} />
                  {sendFlow.result.warnings?.length ? (
                    <Banner kind="info">
                      <strong>What the machine will not have received:</strong>
                      <ul className="banner-list">
                        {sendFlow.result.warnings.map((w) => (
                          <li key={w}>{w}</li>
                        ))}
                      </ul>
                    </Banner>
                  ) : null}
                  <div className="send-actions fill" ref={doneActions}>
                    {sendFlow.result.code === FELLOW_SESSION_EXPIRED ? (
                      <>
                        <Link className="btn btn-primary" to="/fellow">
                          Sign in to Fellow again
                        </Link>
                        <button className="btn" onClick={() => setSendFlow(null)}>
                          Not now
                        </button>
                      </>
                    ) : (
                      <button className="btn btn-primary" onClick={() => setSendFlow(null)}>
                        Done
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="send-copy">
                    <p>{pushTarget}</p>
                    {(sendFlow.step === 'sending' ? sendFlow.savesFirst : edited) ? (
                      <p className="dim">Your unsaved changes are saved here first, then sent.</p>
                    ) : null}
                  </div>
                  <div className="send-actions">
                    {sendFlow.step === 'sending' ? (
                      <button className="btn btn-primary" aria-disabled="true" aria-busy="true">
                        <Working label="Sending" />
                      </button>
                    ) : (
                      <button className="btn btn-primary" onClick={pushToFellow}>
                        <Send aria-hidden="true" />
                        {edited ? 'Save and send' : 'Send'}
                      </button>
                    )}
                    <button
                      className="btn"
                      onClick={() => setSendFlow(null)}
                      disabled={sendFlow.step === 'sending'}
                    >
                      Cancel
                    </button>
                  </div>
                </>
              )}
            </div>
          </Modal>
        ) : null}
      </AnimatePresence>
    </>
  );
}
