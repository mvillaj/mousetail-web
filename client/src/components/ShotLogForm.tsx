import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import {
  SHOT_CURVE_MAX_S,
  SHOT_CURVE_STEP_S,
  TEMP_STEP,
  fitTempToLimits,
  formatRatio,
  formatTemp,
  grindBucket,
  grindSettingError,
  openCoffees,
  settingToMicrons,
  shownTemp,
  storedTemp,
  yieldG,
  type BrewProfileRecord,
  type Coffee,
  type Grinder,
  type Shot,
  type Suggestion,
} from '@brewlab/shared';
import { api } from '../lib/api';
import { useMachines } from '../lib/machines';
import { useLeaveGuard } from '../hooks/useLeaveGuard';
import { fmt } from '../lib/format';
import { POUR_SLACK_S } from '../lib/scaleCurve';
import type { ScaleShot } from '../lib/shotDetector';
import { useTempUnit } from '../hooks/useTempUnit';
import { Banner, DecimalInput, Field, RatingInput } from './ui';
import GrindDial from './GrindDial';
import ShotGlass from './ShotGlass';

interface Lists {
  coffees: Coffee[];
  grinders: Grinder[];
  profiles: BrewProfileRecord[];
}

interface LogProps extends Lists {
  editing?: never;
  defaultCoffeeId?: string;
  // The shot this one follows. Its recipe and grind are copied; what was measured is not.
  basedOn?: Shot | null;
  // Connects a scale, shown beside the pull's heading.
  scaleControl?: ReactNode;
  // Shows the scale's readings above the time and yield, with the yield aimed for and the shot this form keeps.
  scalePanel?: (targetG: number | null, captured: ScaleShot | null) => ReactNode;
  // The latest shot a scale weighed, if one has.
  scaleShot?: ScaleShot | null;
  // `weighed` is the scale's shot this one was logged from, if any.
  onSaved: (shot: Shot, suggestion: Suggestion, weighed: ScaleShot | null) => void;
}

// Correcting a shot already logged: everything it says is the starting point.
interface EditProps extends Lists {
  editing: Shot;
  defaultCoffeeId?: never;
  basedOn?: never;
  scaleControl?: never;
  scalePanel?: never;
  scaleShot?: never;
  onSaved: (shot: Shot) => void;
}

type Props = LogProps | EditProps;

// Sour to bitter on the shared -2…+2 scale, each drawn as the cup it would pour.
const TASTE_CHOICES = [
  { value: -2, label: 'Sour' },
  { value: -1, label: 'A bit sour' },
  { value: 0, label: 'Just right' },
  { value: 1, label: 'A bit bitter' },
  { value: 2, label: 'Bitter' },
] as const;

// A yield typed further than this from the scale's was a different cup.
const SAME_CUP_G = 2;

// The scale's readings to save with the shot. A pour too long to keep saves without them.
function curveOf({ yieldG: scaleG, pourS, weightsG }: ScaleShot, typedG: number) {
  const lastsS = (weightsG.length - 1) * SHOT_CURVE_STEP_S;
  if (Math.abs(typedG - scaleG) > SAME_CUP_G || lastsS > SHOT_CURVE_MAX_S) return undefined;
  return { stepS: SHOT_CURVE_STEP_S, pourS, weightsG };
}

const TIME_HINT = 'Total time on your machine, including pre-infusion.';

const grinderLabel = (g: Grinder) =>
  g.scale.kind === 'stepless' ? `${g.name} · stepless` : g.name;

const emptyGrindHint = ({ scale }: Grinder) =>
  scale.kind === 'stepless'
    ? `Type any number from ${scale.min} to ${scale.max}, decimals included. Skip this if you don't know.`
    : "Skip this if you don't know.";

export default function ShotLogForm(props: Props) {
  const {
    coffees: allCoffees,
    grinders,
    profiles,
    defaultCoffeeId,
    basedOn,
    scaleShot,
    editing,
  } = props;
  const { machines, active } = useMachines();
  const tempUnit = useTempUnit();
  // The recipe and grind come from the shot being corrected, else the one being followed.
  const source = editing ?? basedOn;
  // A finished coffee stays only when the form was opened on it or one of its shots.
  const coffees = openCoffees(allCoffees, defaultCoffeeId ?? source?.coffeeId);
  const usable = profiles.filter((p) => p.profile);

  // A correction shows what the shot says, empty included; only a new shot takes the defaults.
  const [machineId, setMachineId] = useState(
    editing ? (editing.machineId ?? '') : (basedOn?.machineId ?? active?.id ?? ''),
  );
  const machine = machines.find((m) => m.id === machineId) ?? null;
  const profiling = (machine ?? active)?.capabilities.profiling ?? 'none';

  const initialProfile =
    profiling === 'none'
      ? null
      : (usable.find((p) => p.id === source?.profileId) ?? (source ? null : usable[0]) ?? null);
  const initialC = editing
    ? editing.brewTempC
    : (basedOn?.brewTempC ?? initialProfile?.profile.brewTempC ?? 93);
  // What the form opened with, so leaving after any change asks first.
  const [initial] = useState(() => ({
    machineId,
    coffeeId: editing
      ? (editing.coffeeId ?? '')
      : (defaultCoffeeId ?? basedOn?.coffeeId ?? coffees[0]?.id ?? ''),
    grinderId: editing
      ? (editing.grinderId ?? '')
      : (basedOn?.grinderId ?? grinders.find((g) => g.isDefault)?.id ?? grinders[0]?.id ?? ''),
    profileId: initialProfile?.id ?? '',
    grindSetting: String(source?.grindSetting ?? ''),
    doseG: String(source?.doseG ?? initialProfile?.profile.doseG ?? 18),
    // Weighed every time, like the time, so a following shot never copies it.
    yieldGrams: editing
      ? String(editing.yieldG)
      : basedOn
        ? ''
        : String(initialProfile ? yieldG(initialProfile.profile) : 36),
    brewTemp: initialC == null ? '' : String(shownTemp(initialC, tempUnit)),
    shotTimeS: editing ? String(editing.shotTimeS) : '',
    taste: editing?.tasteBalance ?? null,
    rating: editing?.rating ?? null,
    flavourNotes: editing?.flavourNotes.join(', ') ?? '',
    notes: editing?.notes ?? '',
  }));

  const [coffeeId, setCoffeeId] = useState(initial.coffeeId);
  const [grinderId, setGrinderId] = useState(initial.grinderId);
  const [profileId, setProfileId] = useState(initial.profileId);
  const [grindSetting, setGrindSetting] = useState(initial.grindSetting);
  const [doseG, setDoseG] = useState(initial.doseG);
  const [yieldText, setYieldText] = useState(initial.yieldGrams);
  const [yieldTyped, setYieldTyped] = useState(false);
  // Measured every time, so never copied: a copied time would feed the coach a number nobody read.
  const [shotTimeS, setShotTimeS] = useState(initial.shotTimeS);
  // Celsius is what's stored; the text is only how it's shown, so an untouched value saves exactly.
  const [brewTemp, setBrewTemp] = useState<{ c: number | null; text: string }>({
    c: initialC,
    text: initial.brewTemp,
  });
  const [taste, setTaste] = useState<number | null>(initial.taste);
  const [rating, setRating] = useState<number | null>(initial.rating);
  const [flavourNotes, setFlavourNotes] = useState(initial.flavourNotes);
  const [notes, setNotes] = useState(initial.notes);
  // A first shot has no recipe to copy, so it starts open.
  const [recipeOpen, setRecipeOpen] = useState(!source && !initialProfile);
  const [notesOpen, setNotesOpen] = useState(false);
  const [timeMissing, setTimeMissing] = useState(false);
  const timeInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A later pour replaces the first one weighed, but not once a time is in or its yield was corrected:
  // that shot is over, and what's on the scale now is something else. Only its own late drips still count.
  const [weighed, setWeighed] = useState(scaleShot ?? null);
  // Kept while the time is retyped, when the field is empty for a moment.
  const [timeGiven, setTimeGiven] = useState(false);
  const samePour = scaleShot?.startedAt === weighed?.startedAt;
  const [yieldCorrected, setYieldCorrected] = useState(false);
  const open = !weighed || samePour || (!timeGiven && shotTimeS === '' && !yieldCorrected);
  if (scaleShot && scaleShot !== weighed && open) setWeighed(scaleShot);
  // What was typed is never overwritten.
  const yieldWeighed = weighed != null && !yieldTyped;
  const yieldGrams = yieldWeighed ? String(weighed.yieldG) : yieldText;
  const shorterThanPour =
    weighed != null && Number(shotTimeS) > 0 && Number(shotTimeS) < weighed.pourS - POUR_SLACK_S;

  const record = usable.find((p) => p.id === profileId) ?? null;
  const grinder = grinders.find((g) => g.id === grinderId) ?? null;
  const tempRange = (machine ?? active)?.limits.tempC ?? { min: 0, max: 130 };
  const setting = Number(grindSetting);
  // A grind left as logged keeps its microns and isn't checked, like on the server: the grinder
  // may have been edited or recalibrated since.
  const grindKept =
    editing != null &&
    editing.grindSetting != null &&
    grindSetting === initial.grindSetting &&
    grinderId === initial.grinderId;
  const microns = grindKept
    ? editing.grindMicrons
    : grinder && grindSetting !== '' && Number.isFinite(setting)
      ? Math.round(settingToMicrons(grinder, setting))
      : null;
  const grindProblem =
    grinder && grindSetting !== '' && !grindKept ? grindSettingError(grinder, setting) : null;

  const dose = Number(doseG) || 0;
  const out = Number(yieldGrams) || 0;
  const ratioText = dose > 0 && out > 0 ? formatRatio(out / dose) : null;

  const edited =
    shotTimeS !== initial.shotTimeS ||
    taste !== initial.taste ||
    rating !== initial.rating ||
    flavourNotes !== initial.flavourNotes ||
    notes !== initial.notes ||
    grindSetting !== initial.grindSetting ||
    coffeeId !== initial.coffeeId ||
    grinderId !== initial.grinderId ||
    machineId !== initial.machineId ||
    profileId !== initial.profileId ||
    doseG !== initial.doseG ||
    yieldGrams !== initial.yieldGrams ||
    brewTemp.text !== initial.brewTemp;
  useLeaveGuard(
    edited && !busy,
    editing
      ? 'Leave without saving? Your changes to this shot will be lost.'
      : 'Leave without logging? This shot will be lost.',
  );

  function applyProfile(pid: string) {
    setProfileId(pid);
    const p = usable.find((x) => x.id === pid)?.profile;
    if (!p) return;
    setDoseG(String(p.doseG));
    // A yield typed for a shot already weighed is a correction, not a target.
    if (!(weighed && yieldTyped)) {
      setYieldText(String(yieldG(p)));
      setYieldTyped(false);
    }
    setBrewTemp({ c: p.brewTempC, text: String(shownTemp(p.brewTempC, tempUnit)) });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!(Number(shotTimeS) > 0)) {
      setTimeMissing(true);
      timeInput.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // Pre-infusion is part of the profile, not something read off the shot. A corrected shot
      // keeps what it was logged with unless its profile changed.
      const pre = record?.profile.stages.find((s) => s.kind === 'preinfusion');
      const preInfusionS =
        editing && profileId === initial.profileId
          ? editing.preInfusionS
          : record
            ? (pre?.durationS ?? 0)
            : null;
      const body = {
        coffeeId: coffeeId || null,
        grinderId: grinderId || null,
        machineId: machineId || null,
        // A profile the picker can't offer (deleted, or not runnable) stays linked unless changed.
        profileId:
          record?.id ?? (editing && profileId === initial.profileId ? editing.profileId : null),
        grindSetting: grindSetting === '' ? null : Number(grindSetting),
        doseG: Number(doseG),
        yieldG: Number(yieldGrams),
        shotTimeS: Number(shotTimeS),
        preInfusionS,
        // Here rather than while typing: the machine or profile may be picked after.
        brewTempC: brewTemp.c == null ? null : fitTempToLimits(brewTemp.c, tempUnit, tempRange),
        // Not on the form, so a correction carries them through untouched.
        wdt: editing ? editing.wdt : true,
        basket: editing?.basket ?? null,
        peakPressureBar: editing?.peakPressureBar ?? null,
        rating,
        tasteBalance: taste,
        flavourNotes: flavourNotes
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        notes: notes || null,
      };
      if (props.editing) {
        const shot = await api<Shot>(`/shots/${encodeURIComponent(props.editing.id)}`, {
          method: 'PUT',
          body,
        });
        props.onSaved(shot);
      } else {
        const res = await api<{ shot: Shot; suggestion: Suggestion }>('/shots', {
          method: 'POST',
          body: { ...body, curve: weighed ? curveOf(weighed, body.yieldG) : undefined },
        });
        props.onSaved(res.shot, res.suggestion, weighed);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Following a shot, the coffee is part of what was repeated; a first shot asks for it up front.
  const coffeeField = coffees.length ? (
    <Field label="Coffee">
      <select value={coffeeId} onChange={(e) => setCoffeeId(e.target.value)}>
        <option value="">— none —</option>
        {coffees.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} · {c.roaster}
          </option>
        ))}
      </select>
    </Field>
  ) : null;
  // The page head already names the coffee, so the summary is only what was brewed.
  const recipeSummary = [
    record?.name,
    dose > 0 ? `${fmt(dose)} g in` : null,
    brewTemp.text !== '' ? `${brewTemp.text} °${tempUnit}` : null,
    machines.length > 1 ? machine?.name : null,
  ]
    .filter(Boolean)
    .join(' · ');
  // What was written, so the folded row shows the notes themselves.
  const notesSummary = [flavourNotes.trim(), notes.trim().replace(/\s+/g, ' ')]
    .filter(Boolean)
    .join(' · ');

  return (
    <form
      onSubmit={submit}
      className="shot-log"
      // A field in a folded row can't show its error, and the browser then refuses to submit
      // without a word. Unfold the row first so the error appears beside the field.
      onInvalidCapture={(e) => {
        const row = (e.target as Element).closest('details');
        if (row && !row.open) row.open = true;
      }}
    >
      <section className="shot-log-section" aria-labelledby="log-grind">
        {source ? null : coffeeField}

        <div className="shot-log-head">
          <h2 id="log-grind">Grind</h2>
          {grinders.length > 1 || (grinders.length > 0 && !grinder) ? (
            <select
              className="shot-log-grinder"
              aria-label="Grinder"
              value={grinderId}
              onChange={(e) => setGrinderId(e.target.value)}
            >
              {/* Only a corrected shot can have none; offered while it does, so the select shows it. */}
              {grinder ? null : <option value="">No grinder</option>}
              {grinders.map((g) => (
                <option key={g.id} value={g.id}>
                  {grinderLabel(g)}
                </option>
              ))}
            </select>
          ) : grinder ? (
            <span className="small faint">{grinderLabel(grinder)}</span>
          ) : null}
        </div>
        <GrindDial
          grinder={grinder}
          value={grindSetting}
          onChange={setGrindSetting}
          microns={microns}
          problem={grindProblem}
          unchecked={grindKept}
          labelledBy="log-grind"
          describedBy="log-grind-hint"
          last={basedOn?.grindSetting}
        />
        <p className="shot-log-hint" id="log-grind-hint">
          {grindProblem ?? (
            <>
              {microns != null
                ? `About ${microns} µm · ${grindBucket(microns)}`
                : grinder
                  ? emptyGrindHint(grinder)
                  : null}
              {grinders.length ? null : (
                <>
                  <Link className="link" to="/grinders">
                    Add a grinder
                  </Link>{' '}
                  to track this.
                </>
              )}
              {basedOn?.grindSetting != null ? (
                <>
                  {' · '}last shot <span className="mono">{basedOn.grindSetting}</span>
                </>
              ) : null}
            </>
          )}
        </p>
      </section>

      <section className="shot-log-section" aria-labelledby="log-pull">
        <div className="shot-log-head shot-log-pull-head">
          <h2 id="log-pull">The pull</h2>
          {props.scaleControl}
        </div>
        {props.scalePanel?.(record ? yieldG(record.profile) : null, weighed)}
        <div className="shot-log-figures">
          <Field
            label="Shot time (s)"
            hint={
              timeMissing ? (
                <span className="shot-log-missing">
                  {weighed ? 'Type the time your machine shows.' : 'Type the time off your timer.'}
                </span>
              ) : weighed && shorterThanPour ? (
                <span className="shot-log-check">
                  Your scale saw <span className="mono">{Math.round(weighed.pourS)}</span> s of
                  pour, so this looks short. Use your machine's time.
                </span>
              ) : basedOn ? (
                <>
                  {TIME_HINT}{' '}
                  <span className="nowrap">
                    Last <span className="mono">{fmt(basedOn.shotTimeS)}</span>.
                  </span>
                </>
              ) : (
                TIME_HINT
              )
            }
          >
            <DecimalInput
              className="shot-log-figure"
              step="0.1"
              min="1"
              ref={timeInput}
              value={shotTimeS}
              onChange={(text) => {
                setShotTimeS(text);
                if (weighed && text !== '') setTimeGiven(true);
                setTimeMissing(false);
              }}
              aria-invalid={timeMissing || undefined}
            />
          </Field>
          <Field
            label="Yield (g)"
            hint={
              ratioText ? (
                <>
                  {yieldWeighed ? 'From your scale · ratio ' : 'Ratio '}
                  <span className="mono">{ratioText}</span>
                </>
              ) : basedOn ? (
                <>
                  What landed in the cup ·{' '}
                  <span className="nowrap">
                    last <span className="mono">{fmt(basedOn.yieldG)}</span>
                  </span>
                </>
              ) : (
                'What landed in the cup.'
              )
            }
          >
            <DecimalInput
              className="shot-log-figure"
              step="0.1"
              min="1"
              value={yieldGrams}
              onChange={(text) => {
                setYieldText(text);
                setYieldTyped(true);
                if (weighed) setYieldCorrected(true);
              }}
              required
            />
          </Field>
        </div>
      </section>

      <section className="shot-log-section" aria-labelledby="log-taste">
        <h2 id="log-taste">How it tasted</h2>
        <div className="taste-cups" role="radiogroup" aria-labelledby="log-taste">
          {TASTE_CHOICES.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={taste === value}
              className={`taste-cup${taste === value ? ' on' : ''}`}
              onClick={() => setTaste(taste === value ? null : value)}
            >
              <ShotGlass yieldG={36} taste={value} width={52} />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <div className="shot-log-rating" role="group" aria-labelledby="log-rating">
          <span className="small dim" id="log-rating">
            How much you liked it
          </span>
          <RatingInput value={rating} onChange={setRating} />
        </div>
      </section>

      <details
        className="shot-log-more"
        open={recipeOpen}
        onToggle={(e) => setRecipeOpen(e.currentTarget.open)}
      >
        <summary>
          <span className="shot-log-more-title">Recipe</span>
          <span className="shot-log-more-summary">{recipeSummary || 'Dose and temperature'}</span>
          <ChevronDown aria-hidden="true" />
        </summary>
        <div className="shot-log-more-body">
          {source ? coffeeField : null}
          {machines.length > 1 ? (
            <Field label="Machine">
              <select value={machineId} onChange={(e) => setMachineId(e.target.value)}>
                <option value="">— none —</option>
                {machines.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          {profiling !== 'none' ? (
            <Field
              label="Profile"
              hint={
                usable.length ? (
                  'Choosing one fills in dose, yield and temperature.'
                ) : (
                  <>
                    No profiles yet.{' '}
                    <Link className="link" to="/profiles">
                      Make or import one
                    </Link>
                    .
                  </>
                )
              }
            >
              <select value={profileId} onChange={(e) => applyProfile(e.target.value)}>
                <option value="">— none —</option>
                {usable.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          <div className="shot-log-figures">
            <Field label="Dose (g)">
              <DecimalInput step="0.1" value={doseG} onChange={setDoseG} required />
            </Field>
            <Field
              label={`Temperature (°${tempUnit})`}
              hint={`${shownTemp(tempRange.min, tempUnit)}–${formatTemp(tempRange.max, tempUnit)} on this machine`}
            >
              <DecimalInput
                inputMode={tempUnit === 'C' ? 'decimal' : 'numeric'}
                step={TEMP_STEP[tempUnit]}
                min={shownTemp(tempRange.min, tempUnit)}
                max={shownTemp(tempRange.max, tempUnit)}
                value={brewTemp.text}
                onChange={(text) =>
                  setBrewTemp({
                    c: text === '' ? null : storedTemp(Number(text), tempUnit),
                    text,
                  })
                }
              />
            </Field>
          </div>
        </div>
      </details>

      <details
        className="shot-log-more"
        open={notesOpen}
        onToggle={(e) => setNotesOpen(e.currentTarget.open)}
      >
        <summary>
          <span className="shot-log-more-title">Notes</span>
          <span className="shot-log-more-summary">
            {notesSummary || 'Flavours, and what you changed'}
          </span>
          <ChevronDown aria-hidden="true" />
        </summary>
        <div className="shot-log-more-body">
          <Field label="Flavour notes" hint="Comma separated.">
            <input
              value={flavourNotes}
              onChange={(e) => setFlavourNotes(e.target.value)}
              placeholder="peach, jasmine, black tea"
            />
          </Field>
          <Field label="Notes">
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="What did you change, and what happened?"
            />
          </Field>
        </div>
      </details>

      {error ? <Banner kind="bad">{error}</Banner> : null}

      <button
        type="submit"
        className="btn btn-primary btn-lg shot-log-submit"
        disabled={busy || grindProblem != null}
      >
        {busy ? 'Saving…' : editing ? 'Save changes' : 'Log shot'}
      </button>
    </form>
  );
}
