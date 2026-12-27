import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { ArrowDown, ArrowUp, Copy, Plus, QrCode, RefreshCw, Send, Sparkles, X } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  DEFAULT_TRANSITION,
  FELLOW_DRIFTED,
  FELLOW_NAME_TAKEN,
  FELLOW_SESSION_EXPIRED,
  ES1_LIMITS,
  RANGE_NOTES,
  TEMP_STEP,
  buildStages,
  makeStage,
  formatRatio,
  formatTemp,
  shownTemp,
  splitStages,
  storedTemp,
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
  type TempUnit,
  type Transition,
  PROFILE_DESCRIPTION_MAX,
  PROFILE_ROASTER_MAX,
} from '@brewlab/shared';
import { api, ApiError, rememberAnswer, useApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDelayPassed } from '../hooks/useDelayPassed';
import { useLeaveGuard } from '../hooks/useLeaveGuard';
import { KEEP_SCROLL } from '../hooks/useScrollToTop';
import { useElapsed } from '../hooks/useElapsed';
import { isSuggestionState, requestSuggestion } from '../hooks/useSuggestProfile';
import {
  Banner,
  Field,
  fitNumber,
  Modal,
  NumberInput,
  Segmented,
  SaveButton,
  Working,
} from '../components/ui';
import { useToast } from '../components/Toast';
import CardMenu, { type CardMenuItem } from '../components/CardMenu';
import PhaseCurve from '../components/PhaseCurve';
import { ProfileShape, STAGE_COLOUR, STAGE_NAME, curveBarFraction } from '../components/charts';
import { fmt } from '../lib/format';
import { EASE_OUT } from '../lib/motion';
import { useTempUnit } from '../hooks/useTempUnit';
import { SendResult, SendSteps, type SendOutcome } from '../components/SendFlow';
import MakeActive, { type SentTo } from '../components/MakeActive';
import ProfileDrift, { type DriftChange } from '../components/ProfileDrift';
import Tooltip from '../components/Tooltip';
import BrewLink from '../components/BrewLink';
import Checkbox from '../components/Checkbox';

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
interface PushResult extends SendOutcome, SentTo {
  warnings?: string[];
  // FELLOW_SESSION_EXPIRED when Fellow refused the stored token; FELLOW_NAME_TAKEN when the machine has the name.
  code?: string;
  // With FELLOW_DRIFTED: what was changed in the Fellow app.
  changes?: DriftChange[];
}

// Said by the Sync button's tooltip, and to screen readers, whenever its dot is showing.
const UNSENT_NOTE = 'You have changes your machine doesn’t have yet.';

// What /fellow/check says about the machine's copy.
type FellowCheck =
  { status: 'gone' | 'unknown' | 'in_sync' } | { status: 'changed'; changes: DriftChange[] };

// The send dialog walks these in order; `done` holds what Fellow answered.
type SendFlow =
  // No Fellow account to send to: it says how to connect one, and goes no further.
  | { step: 'connect' }
  | { step: 'confirm' }
  // Sync with Fellow: asking the machine where its copy stands, then what that means.
  | { step: 'checking' }
  | { step: 'checked'; title: string; message: string; canSend: boolean }
  // `savesFirst` keeps the confirm step's copy on screen while saving clears `edited`.
  | { step: 'sending'; savesFirst: boolean }
  // The machine's copy changed in the Fellow app, so nothing was sent until the user chooses a side.
  | { step: 'drifted'; changes: DriftChange[] }
  | { step: 'done'; title: string; result: PushResult };

const doneWith = (result: PushResult): SendFlow => ({
  step: 'done',
  title: result.ok ? 'Sent' : result.code === FELLOW_NAME_TAKEN ? 'Not sent' : 'Fellow said no',
  result,
});
// The share dialog: asking Fellow for a link, then the link or why there isn't one.
type ShareFlow =
  | { step: 'making' }
  | { step: 'ready'; link: string }
  | { step: 'failed'; message: string; expired: boolean };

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

// The machine takes hundredths of a °C; these steps are this editor's choice.
const TEMP_NOTES: Record<TempUnit, { range: string; step: string }> = {
  F: {
    range: ' Temperatures here are in Fahrenheit.',
    step: 'Temperatures here are set in whole degrees Fahrenheit.',
  },
  C: {
    range: ' Temperatures here are in Celsius.',
    step: 'Temperatures here are set in half degrees Celsius.',
  },
};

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
  const { user } = useAuth();
  const tempUnit = useTempUnit();

  const [profile, setProfile] = useState<Es1Profile>(draft?.draft ?? BLANK);
  const [isPublic, setIsPublic] = useState(false);
  const [description, setDescription] = useState(draft?.draft.description ?? '');
  const [status, setStatus] = useState<{ kind: 'bad' | 'info'; text: string } | null>(null);
  const [sendFlow, setSendFlow] = useState<SendFlow | null>(null);
  const [shareFlow, setShareFlow] = useState<ShareFlow | null>(null);
  // The result replaces the focused Send button, so focus moves to what to do next.
  const doneActions = useRef<HTMLDivElement>(null);
  const sendStep = sendFlow?.step;
  useEffect(() => {
    if (sendStep === 'done' || sendStep === 'checked' || sendStep === 'drifted')
      doneActions.current?.querySelector<HTMLElement>('a, button')?.focus();
  }, [sendStep]);
  const [busy, setBusy] = useState(false);
  // Saving locks the other actions but not the Save button, which would lose focus if disabled.
  const [saving, setSaving] = useState(false);
  const working = busy || saving;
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

  // The form is editable while a fresh copy loads, so a late answer MUST NOT replace newer edits.
  const showRecord = useEffectEvent((saved: BrewProfileRecord) => {
    const savedDescription = saved.description ?? '';
    setSavedSnapshot(snapshotOf(saved.profile, savedDescription, saved.isPublic));
    if (edited && loadedId === saved.id) return;
    setProfile(saved.profile);
    setIsPublic(saved.isPublic);
    setDescription(savedDescription);
    setLoadedId(saved.id);
  });
  // In the same commit, not after it: an edit made in between would be taken for the old form and lost.
  useLayoutEffect(() => {
    if (record.data) showRecord(record.data);
  }, [record.data]);

  const total = totalDurationS(profile);
  // More characters than the phone bar fits beside its icons at full size, such as 22.5→112.5 g.
  const longReadout = `${profile.doseG}→${yieldG(profile)} g`.length > 11 || total >= 1000;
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
    const preInfusion = on
      ? (parked.pre ?? { id: newId('pre'), durationS: 5, pressureBar: 3, flowLimitMlS: 4.5 })
      : null;
    setShot({ ...shot, preInfusion });
    setFocusKey(preInfusion ? `seconds-${preInfusion.id}` : 'add-pre');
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
    setFocusKey(next.rampDown ? `seconds-${next.rampDown.id}` : 'add-ramp');
  }

  function patchRamp(changes: Partial<RampDownStep>) {
    if (!shot.rampDown) return;
    setShot({ ...shot, rampDown: { ...shot.rampDown, ...changes } });
  }

  function addInfusion() {
    const last = shot.infusions.at(-1);
    // Steps usually descend, so offer the next one a bar lower.
    const added = {
      id: newId('inf'),
      durationS: last?.durationS ?? 22,
      pressureBar: Math.max(ES1_LIMITS.pressureBar.min, (last?.pressureBar ?? 9) - 1),
    };
    setShot({ ...shot, infusions: [...shot.infusions, added] });
    setFocusKey(`seconds-${added.id}`);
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
    const next = shot.infusions.filter((_, i) => i !== index);
    setShot({ ...shot, infusions: next });
    // The removed row took its menu with it; land on the step that took its place.
    setFocusKey(`seconds-${next[Math.min(index, next.length - 1)].id}`);
    setAnnouncement(`Step ${index + 1} removed.`);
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
    // React can drop focus when it reorders the row, so put it back on the moved step's menu.
    setFocusKey(`menu-${next[target].id}`);
    setAnnouncement(`Step ${index + 1} moved to ${target + 1}.`);
  }

  // Adding, removing, moving or copying a row re-renders it; put focus where the change landed.
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    if (!focusKey) return;
    const target = document.querySelector<HTMLElement>(`[data-focus="${focusKey}"]`);
    // A row's menu is marked on its wrapper, so focus the menu's button.
    (target?.matches('input, button') ? target : target?.querySelector('button'))?.focus();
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
    setSaving(true);
    setStatus(null);
    // What is on screen is what gets saved, so a design still on its way MUST NOT replace it.
    redesignRequest.current?.abort();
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
        rememberAnswer(`/profiles/${created.id}`, created);
        navigate(`/profiles/${created.id}`, { replace: true, state: KEEP_SCROLL });
        setSavedSnapshot(sent);
      } else {
        await api(`/profiles/${id}`, { method: 'PATCH', body });
        // Before the reload, so only what was typed since the save counts as an edit.
        setSavedSnapshot(sent);
        await record.reload();
      }
      return { saved: true };
    } catch (err) {
      return { saved: false, error: (err as Error).message };
    } finally {
      setSaving(false);
    }
  }

  // The Save button reports a failure in a toast; Send reads the result instead.
  async function saveFromButton() {
    const result = await save();
    if (!result.saved) throw new Error(result.error);
  }

  // A link loads the machine's copy, so it only stands for the profile while that copy is unedited.
  const savedLink = edited ? null : (record.data?.shareLink ?? null);
  // Mirrors shareTarget on the server: only the owner can ask Fellow, through a working connection.
  const canMakeLink =
    record.data?.userId === user?.id &&
    fellow.data?.optedIn === true &&
    fellow.data.connected &&
    !fellow.data.expired &&
    origin === 'custom' &&
    record.data?.syncState === 'pushed' &&
    Boolean(record.data.fellowProfileId) &&
    Boolean(record.data.sourceDeviceId) &&
    !edited;
  const shareable = Boolean(savedLink) || canMakeLink;
  // Edits that the machine's copy does not have yet: saved since the last send, or not saved at all.
  const hasUnsent = edited || record.data?.syncState === 'stale';
  const unsentNote = useId();
  // A profile Mousetail sent and can still reach: only those have a copy on the machine to compare.
  const canSync =
    !isNew &&
    record.data?.userId === user?.id &&
    fellow.data?.optedIn === true &&
    fellow.data.connected &&
    !fellow.data.expired &&
    origin === 'custom' &&
    Boolean(record.data?.fellowProfileId) &&
    Boolean(record.data?.sourceDeviceId);

  async function shareViaFellow() {
    if (savedLink) {
      setShareFlow({ step: 'ready', link: savedLink });
      return;
    }
    setShareFlow({ step: 'making' });
    try {
      const res = await api<{ shareLink: string }>(`/fellow/share/${id}`, { method: 'POST' });
      setShareFlow({ step: 'ready', link: res.shareLink });
      await record.reload();
    } catch (err) {
      const body = err instanceof ApiError ? (err.body as { code?: string } | null) : null;
      setShareFlow({
        step: 'failed',
        message: (err as Error).message,
        expired: body?.code === FELLOW_SESSION_EXPIRED,
      });
    }
  }

  // Fellow gets the saved record, never the form, so save first or "Sent" would be a lie.
  async function pushToFellow(overwrite = false) {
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
      const res = await api<PushResult>(`/fellow/push/${id}`, {
        method: 'POST',
        body: overwrite ? { overwrite: true } : {},
      });
      setSendFlow(doneWith(res));
      await record.reload();
    } catch (err) {
      // A rejection still carries the warnings; keep them.
      const body = err instanceof ApiError ? (err.body as Partial<PushResult> | null) : null;
      if (body?.code === FELLOW_DRIFTED && body.changes) {
        setSendFlow({ step: 'drifted', changes: body.changes });
        return;
      }
      setSendFlow(doneWith({ ...body, ok: false, message: (err as Error).message }));
    } finally {
      setBusy(false);
    }
  }

  // Looks without sending: only a changed copy asks the user to choose.
  async function syncWithFellow() {
    setSendFlow({ step: 'checking' });
    try {
      const check = await api<FellowCheck>(`/fellow/check/${id}`);
      if (check.status === 'changed') {
        setSendFlow({ step: 'drifted', changes: check.changes });
      } else if (check.status === 'in_sync') {
        setSendFlow(
          hasUnsent
            ? {
                step: 'checked',
                title: 'Fellow is unchanged',
                message:
                  'Nothing changed in the Fellow app since the last sync. You have changes that are not on your machine yet.',
                canSend: true,
              }
            : {
                step: 'checked',
                title: 'In sync',
                message: 'This profile matches the one on your machine.',
                canSend: false,
              },
        );
      } else if (check.status === 'unknown') {
        setSendFlow({
          step: 'checked',
          title: 'Not checked',
          message:
            'Mousetail has no saved copy from the last sync, so it cannot tell whether this changed in Fellow. Sending replaces the version on your machine, and later changes can then be checked.',
          canSend: true,
        });
      } else {
        setSendFlow({
          step: 'checked',
          title: 'Not on your machine',
          message:
            'This profile is no longer on your machine. Sending adds it again as a new profile.',
          canSend: true,
        });
      }
    } catch (err) {
      const body = err instanceof ApiError ? (err.body as Partial<PushResult> | null) : null;
      setSendFlow({
        step: 'done',
        title: 'Not checked',
        result: { ok: false, message: (err as Error).message, code: body?.code },
      });
    }
  }

  // A copy that arrives after the person left MUST NOT pull them away.
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  // Fellow's own profiles can't be published, but a copy can.
  async function duplicate() {
    if (edited && !window.confirm('Duplicate without your unsaved changes? They will be lost.'))
      return;
    setBusy(true);
    try {
      const copy = await api<BrewProfileRecord>(`/profiles/${id}/clone`, { method: 'POST' });
      if (!open.current) return;
      // The copy opens at once, with no loading page for the navigation to come back over.
      rememberAnswer(`/profiles/${copy.id}`, copy);
      navigate(`/profiles/${copy.id}`);
    } catch (err) {
      setBusy(false);
      toast({
        kind: 'error',
        title: `Couldn’t duplicate “${profile.name}”`,
        description: (err as Error).message,
      });
    }
  }

  // Fellow's copy replaces this one; the form follows once the record reloads.
  async function useFellowVersion() {
    setBusy(true);
    try {
      const pulled = await api<BrewProfileRecord>(`/fellow/pull/${id}`, { method: 'POST' });
      // Unsaved edits are given up here, so Fellow's version replaces them. Shown from the answer:
      // a reload that failed would leave the old values looking saved.
      setSavedSnapshot(latestSnapshot.current);
      record.setData(pulled);
      setSendFlow({
        step: 'done',
        title: 'Updated from Fellow',
        result: { ok: true, message: 'This profile now matches the version on your machine.' },
      });
    } catch (err) {
      const body = err instanceof ApiError ? (err.body as Partial<PushResult> | null) : null;
      setSendFlow({
        step: 'done',
        title: 'Not updated',
        result: { ok: false, message: (err as Error).message, code: body?.code },
      });
    } finally {
      setBusy(false);
    }
  }

  if (!isNew && loadedId !== id) {
    if (record.error) return <Banner kind="bad">{record.error}</Banner>;
    return loadingPassed ? <p className="faint">Loading…</p> : null;
  }

  const sendLabel = clonesOnPush ? 'Save to Fellow as a copy' : 'Send to Fellow';
  const syncButton = (
    <button
      className="btn profile-send"
      onClick={syncWithFellow}
      disabled={working}
      aria-label="Sync with Fellow"
      aria-describedby={hasUnsent ? unsentNote : undefined}
      title={hasUnsent ? undefined : 'Sync with Fellow'}
      data-unsent={hasUnsent || undefined}
    >
      <RefreshCw size={16} aria-hidden="true" />
      <span className="profile-send-text">Sync with Fellow</span>
      {hasUnsent ? (
        <span id={unsentNote} className="sr-only">
          {UNSENT_NOTE}
        </span>
      ) : null}
    </button>
  );
  const actions = (
    <div className="row profile-actions">
      {!isNew ? (
        <span className="profile-dirty" aria-live="polite">
          {edited ? 'Unsaved changes' : ''}
        </span>
      ) : null}
      {/* A profile already on the machine is sent from Sync, which looks at the machine first.
          An untouched factory or Drop import would only send Fellow an identical copy. */}
      {fellowOn && !canSync && !(clonesOnPush && record.data?.syncState === 'pushed' && !edited) ? (
        <button
          className="btn profile-send"
          onClick={() => setSendFlow({ step: fellow.data?.connected ? 'confirm' : 'connect' })}
          disabled={working || isNew || overLimit}
          aria-label={sendLabel}
          title={sendLabel}
        >
          <Send size={16} aria-hidden="true" />
          {/* Phones show just the icon: the bar has room for one word. */}
          <span className="profile-send-text">{sendLabel}</span>
        </button>
      ) : null}
      {canSync ? (
        // A tooltip explains the dot; with no dot the plain title is enough.
        hasUnsent ? (
          <Tooltip content={UNSENT_NOTE}>{syncButton}</Tooltip>
        ) : (
          syncButton
        )
      ) : null}
      {shareable ? (
        <button
          className="btn profile-send"
          onClick={shareViaFellow}
          disabled={working}
          aria-label="Share via Fellow"
          title="Share via Fellow"
        >
          <QrCode size={16} aria-hidden="true" />
          <span className="profile-send-text">Share</span>
        </button>
      ) : null}
      <SaveButton
        label="Save"
        onSave={saveFromButton}
        disabled={busy || overLimit || (!isNew && !edited && !saving)}
        edited={edited}
      />
    </div>
  );

  const notices = (
    <>
      {status ? (
        <div className="mb-4">
          <Banner kind={status.kind}>{status.text}</Banner>
        </div>
      ) : null}

      <AnimatePresence initial={false}>
        {draft ? (
          // Folds away once saved, so the form slides up instead of jumping.
          <m.div
            key="suggestion"
            className="suggestion-fold"
            exit={{ height: 0, opacity: 0, pointerEvents: 'none' }}
            transition={{ duration: 0.28, ease: EASE_OUT }}
          >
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
                      {shownTemp(draft.draft.brewTempC, tempUnit)}
                      <span className="unit">°{tempUnit}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>Ratio</dt>
                    <dd>
                      {formatRatio(draft.draft.ratio)}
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
                Nothing is saved yet. Change anything you disagree with, then Save. Pick another
                goal to design it again.
              </p>
            </section>
          </m.div>
        ) : null}
      </AnimatePresence>

      {fellowOn && clonesOnPush ? (
        <div className="mb-4">
          <Banner kind="info">
            This came off your machine as one of Fellow's own profiles, so it is read-only up there.
            Editing it here is fine — sending it back saves a separate copy in your custom folder
            and leaves the original alone.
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
        <Field label={`Temp (°${tempUnit})`} hint={RANGE_NOTES.temp[tempUnit]}>
          <NumberInput
            step={TEMP_STEP[tempUnit]}
            min={shownTemp(ES1_LIMITS.tempC.min, tempUnit)}
            max={shownTemp(ES1_LIMITS.tempC.max, tempUnit)}
            value={shownTemp(profile.brewTempC, tempUnit)}
            onChange={(n) => patch({ brewTempC: storedTemp(n, tempUnit) })}
            onAdjust={adjustNote('Temp', (n) => `${n} °${tempUnit}`, TEMP_NOTES[tempUnit])}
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

  // On the rule above the row, so the bars line up with the chart without taking a row of their own.
  function phaseTrack(id: string, kind: Es1Profile['stages'][number]['kind']) {
    const at = spans.get(id);
    return (
      <div className="phase-track" aria-hidden="true">
        {at ? (
          <div className="phase-track-time">
            <span
              className="phase-span"
              style={{
                left: `${at.from * 100}%`,
                // A hair short, so neighbouring phases read as two.
                width: `calc(${(at.to - at.from) * 100}% - 3px)`,
                // A ramp down fades as its pressure falls.
                background:
                  kind === 'rampdown'
                    ? `linear-gradient(to right, ${STAGE_COLOUR[kind]}, color-mix(in oklab, ${STAGE_COLOUR[kind]} 35%, var(--surface)))`
                    : STAGE_COLOUR[kind],
              }}
            />
          </div>
        ) : null}
      </div>
    );
  }

  const unit = (text: string) => (
    <span className="phase-unit" aria-hidden="true">
      {text}
    </span>
  );

  function phaseMenu(id: string, label: string, items: CardMenuItem[]) {
    if (!items.length) return null;
    return (
      <div className="phase-menu" data-focus={`menu-${id}`}>
        <CardMenu label={label} items={items} />
      </div>
    );
  }

  function phaseRows() {
    const pre = shot.preInfusion;
    const ramp = shot.rampDown;
    const last = shot.infusions.at(-1)?.pressureBar ?? ES1_LIMITS.pressureBar.max;
    const full = stagesLeft <= 0;
    return (
      <>
        {pre ? (
          <div className="phase-row">
            {phaseTrack(pre.id, 'preinfusion')}
            <div className="phase-line">
              <div className="phase-name">
                <strong>{STAGE_NAME.preinfusion}</strong>
              </div>
              <div className="phase-inputs">
                <label className="phase-num-input">
                  <NumberInput
                    aria-label="Pre-infusion seconds"
                    data-focus={`seconds-${pre.id}`}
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
              {phaseMenu(pre.id, 'More for pre-infusion', [
                {
                  label: 'Remove pre-infusion',
                  icon: X,
                  danger: true,
                  onSelect: () => togglePreInfusion(false),
                },
              ])}
            </div>
          </div>
        ) : null}

        {shot.infusions.map((inf, i) => {
          const only = shot.infusions.length === 1;
          const step = i + 1;
          const items: CardMenuItem[] = [];
          if (i > 0)
            items.push({
              label: 'Move earlier',
              icon: ArrowUp,
              onSelect: () => moveInfusion(i, -1),
            });
          if (i < shot.infusions.length - 1)
            items.push({
              label: 'Move later',
              icon: ArrowDown,
              onSelect: () => moveInfusion(i, 1),
            });
          if (!full)
            items.push({ label: 'Duplicate', icon: Copy, onSelect: () => duplicateInfusion(i) });
          if (!only)
            items.push({
              label: 'Remove',
              icon: X,
              danger: true,
              onSelect: () => removeInfusion(i),
            });
          return (
            <div className="phase-row" key={inf.id}>
              {phaseTrack(inf.id, 'infusion')}
              <div className="phase-line">
                <div className="phase-name">
                  <strong>{STAGE_NAME.infusion}</strong>
                  {only ? null : <span className="phase-from">step {step}</span>}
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
                {phaseMenu(inf.id, only ? 'More for infusion' : `More for step ${step}`, items)}
              </div>
            </div>
          );
        })}

        {ramp ? (
          <div className="phase-row">
            {phaseTrack(ramp.id, 'rampdown')}
            <div className="phase-line">
              <div className="phase-name">
                <strong>{STAGE_NAME.rampdown}</strong>
                <span className="phase-from">from {fmt(last)} bar</span>
              </div>
              <div className="phase-inputs">
                <label className="phase-num-input">
                  <NumberInput
                    aria-label="Ramp-down seconds"
                    data-focus={`seconds-${ramp.id}`}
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
              {phaseMenu(ramp.id, 'More for ramp down', [
                {
                  label: 'Remove ramp down',
                  icon: X,
                  danger: true,
                  onSelect: () => toggleRampDown(false),
                },
              ])}
            </div>
          </div>
        ) : null}

        <div className="phase-add">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={addInfusion}
            disabled={full}
          >
            <Plus aria-hidden="true" />
            Add step
          </button>
          {pre ? null : (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              data-focus="add-pre"
              onClick={() => togglePreInfusion(true)}
              disabled={full}
            >
              <Plus aria-hidden="true" />
              Add pre-infusion
            </button>
          )}
          {ramp ? null : (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              data-focus="add-ramp"
              onClick={() => toggleRampDown(true)}
              disabled={full}
            >
              <Plus aria-hidden="true" />
              Add ramp down
            </button>
          )}
          {full ? <span className="phase-from">{fullNote}</span> : null}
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
                {total} s · {profile.doseG}
                <span className="profile-arrow">→</span>
                {yieldG(profile)} g
                <span className="profile-strip-temp">
                  {' '}
                  · {formatTemp(profile.brewTempC, tempUnit)}
                </span>
              </span>
            </div>
            {/* The phone bar's figures; the title and Name field already say whose they are. */}
            <div className="profile-readout mono" data-long={longReadout || undefined}>
              <span className="profile-readout-yield">
                {profile.doseG}
                <span className="profile-arrow">→</span>
                {yieldG(profile)} g
                {!isNew && edited ? (
                  <span className="profile-readout-dot" aria-hidden="true" />
                ) : null}
              </span>
              <span className="profile-readout-rest">
                {total} s · {formatRatio(profile.ratio)}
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
              <Field
                label={
                  <span className="profile-label-split">
                    Roaster
                    <span className="profile-label-note">Optional</span>
                  </span>
                }
              >
                <input
                  value={profile.roasterName ?? ''}
                  onChange={(e) =>
                    // Kept as '' when cleared, so it still beats the imported original's roaster.
                    patch({ roasterName: e.target.value })
                  }
                  placeholder="Onyx Coffee Lab"
                  maxLength={PROFILE_ROASTER_MAX}
                />
              </Field>
              <Field
                label={
                  <span className="profile-label-split">
                    Description
                    <span className="profile-label-note">Optional</span>
                  </span>
                }
                hint={
                  // Only near the limit, where typing would stop without saying why.
                  description.length > PROFILE_DESCRIPTION_MAX - 200
                    ? `${description.length} of ${PROFILE_DESCRIPTION_MAX} characters`
                    : undefined
                }
              >
                <textarea
                  className="profile-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="When you reach for this one."
                  maxLength={PROFILE_DESCRIPTION_MAX}
                  rows={3}
                />
              </Field>
            </div>
            {clonesOnPush ? (
              <div className="row-wrap profile-publish">
                <span className="dim">
                  This is one of Fellow’s own profiles, so only a copy can be published to Explore.
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void duplicate()}
                  disabled={working}
                >
                  <Copy aria-hidden="true" />
                  Duplicate
                </button>
              </div>
            ) : (
              <label className="checkbox profile-publish">
                <Checkbox checked={isPublic} onCheckedChange={setIsPublic} />
                Publish to Explore so other people can clone it
              </label>
            )}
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
              Start with a gentle pre-infusion, set your pressure for the main extraction, and
              optionally taper off toward the end. To create a declining pressure profile, use a
              series of steps at progressively lower pressures.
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
              <PhaseCurve profile={profile} />
              {shot.preInfusion ? (
                <p className="phase-legend">
                  <svg width="18" height="6" aria-hidden="true">
                    <line
                      x1="0"
                      x2="18"
                      y1="3"
                      y2="3"
                      stroke="var(--cool)"
                      strokeWidth="1.4"
                      strokeDasharray="4 3"
                    />
                  </svg>
                  Fill-flow limit, set by pre-infusion
                </p>
              ) : null}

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
            {/* Fellow doesn't say how fast the water cools, so the curve can't show it. */}
            {profile.decliningTemp ? (
              <p className="profile-foot">
                Declining temperature is on: the water starts at{' '}
                {formatTemp(profile.brewTempC, tempUnit)} and cools through the shot. Fellow
                doesn&rsquo;t publish how fast, so the curve doesn&rsquo;t draw it.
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
              sendFlow.step === 'connect'
                ? 'Connect your Fellow account'
                : sendFlow.step === 'confirm'
                  ? clonesOnPush
                    ? 'Save a copy to Fellow?'
                    : 'Send to Fellow?'
                  : sendFlow.step === 'sending'
                    ? 'Sending…'
                    : sendFlow.step === 'checking'
                      ? 'Checking…'
                      : sendFlow.step === 'drifted'
                        ? 'Changed in Fellow'
                        : sendFlow.title
            }
            dismissible={sendFlow.step !== 'sending' && sendFlow.step !== 'checking'}
            narrow
            onClose={() => setSendFlow(null)}
          >
            <div className="send-flow">
              {/* Present from the first step, so screen readers hear each change. */}
              <p className="sr-only" role="status">
                {sendFlow.step === 'sending'
                  ? 'Sending'
                  : sendFlow.step === 'checking'
                    ? 'Checking Fellow'
                    : sendFlow.step === 'checked'
                      ? sendFlow.title
                      : sendFlow.step === 'done'
                        ? `${sendFlow.title}. ${sendFlow.result.message}`
                        : sendFlow.step === 'drifted'
                          ? 'Changed in Fellow. Choose which version to keep.'
                          : ''}
              </p>
              {sendFlow.step === 'connect' ||
              sendFlow.step === 'drifted' ||
              sendFlow.step === 'checking' ||
              sendFlow.step === 'checked' ? null : (
                <SendSteps flow={sendFlow} />
              )}
              {sendFlow.step === 'connect' ? (
                <>
                  <p className="m-0">
                    Sending a profile to your machine goes through your Fellow account, and none is
                    connected yet.
                  </p>
                  <div className="send-actions fill">
                    <Link className="btn btn-primary" to="/fellow">
                      Connect Fellow
                    </Link>
                    <button className="btn" onClick={() => setSendFlow(null)}>
                      Not now
                    </button>
                  </div>
                </>
              ) : sendFlow.step === 'checking' ? (
                <p className="m-0">
                  <Working label="Asking Fellow" />
                </p>
              ) : sendFlow.step === 'checked' ? (
                <>
                  <p className="m-0">{sendFlow.message}</p>
                  <div className="send-actions fill" ref={doneActions}>
                    {sendFlow.canSend ? (
                      <button className="btn btn-primary" onClick={() => pushToFellow()}>
                        <Send aria-hidden="true" />
                        {edited ? 'Save and send' : 'Send to Fellow'}
                      </button>
                    ) : null}
                    <button
                      className={`btn${sendFlow.canSend ? '' : ' btn-primary'}`}
                      onClick={() => setSendFlow(null)}
                    >
                      {sendFlow.canSend ? 'Not now' : 'Done'}
                    </button>
                  </div>
                </>
              ) : sendFlow.step === 'drifted' ? (
                <>
                  <p className="m-0">
                    This profile was changed in the Fellow app since it was last synced. Sending
                    would replace those changes.
                  </p>
                  <ProfileDrift changes={sendFlow.changes} />
                  {edited ? (
                    <p className="dim m-0">
                      You have unsaved changes here. Using Fellow&rsquo;s version discards them.
                    </p>
                  ) : null}
                  <div className="send-actions fill" ref={doneActions}>
                    <button
                      className="btn btn-primary"
                      disabled={working}
                      onClick={() => pushToFellow(true)}
                    >
                      Keep Mousetail and send
                    </button>
                    <button className="btn" disabled={working} onClick={useFellowVersion}>
                      Use Fellow&rsquo;s version
                    </button>
                    <button className="btn" onClick={() => setSendFlow(null)}>
                      Cancel
                    </button>
                  </div>
                </>
              ) : sendFlow.step === 'done' ? (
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
                  {sendFlow.result.ok ? <MakeActive sent={sendFlow.result} /> : null}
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
                      <button className="btn btn-primary" onClick={() => pushToFellow()}>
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
        {shareFlow ? (
          <Modal
            key="share"
            title={shareFlow.step === 'failed' ? 'No link' : 'Share via Fellow'}
            narrow
            onClose={() => setShareFlow(null)}
          >
            <div className="send-flow">
              {shareFlow.step === 'making' ? (
                <p role="status">
                  <Working label="Asking Fellow for a link" />
                </p>
              ) : shareFlow.step === 'ready' ? (
                <>
                  <p className="m-0">
                    Anyone with this link can load “{profile.name}” in the Fellow app.
                    {isPublic ? ' It’s also on Explore, since this profile is shared.' : ''}
                  </p>
                  <BrewLink link={shareFlow.link} name={profile.name} />
                </>
              ) : (
                <>
                  <Banner kind="bad">{shareFlow.message}</Banner>
                  <div className="send-actions fill">
                    {shareFlow.expired ? (
                      <Link className="btn btn-primary" to="/fellow">
                        Sign in to Fellow again
                      </Link>
                    ) : null}
                    <button className="btn" onClick={() => setShareFlow(null)}>
                      Close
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
