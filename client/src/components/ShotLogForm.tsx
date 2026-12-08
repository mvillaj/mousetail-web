import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import {
  grindBucket,
  grindSettingError,
  openCoffees,
  settingToMicrons,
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
import { fToC, fmt, roundF } from '../lib/format';
import { Banner, Field, RatingInput } from './ui';
import GrindDial from './GrindDial';
import ShotGlass from './ShotGlass';

interface Props {
  coffees: Coffee[];
  grinders: Grinder[];
  profiles: BrewProfileRecord[];
  defaultCoffeeId?: string;
  // The shot this one follows. Its recipe and grind are copied; what was measured is not.
  basedOn?: Shot | null;
  // Set when the person asked to repeat a shot's numbers, yield included.
  copyYield?: boolean;
  onSaved: (shot: Shot, suggestion: Suggestion) => void;
}

// Sour to bitter on the shared -2…+2 scale, each drawn as the cup it would pour.
const TASTE_CHOICES = [
  { value: -2, label: 'Sour' },
  { value: -1, label: 'A bit sour' },
  { value: 0, label: 'Just right' },
  { value: 1, label: 'A bit bitter' },
  { value: 2, label: 'Bitter' },
] as const;

const LEAVE_MESSAGE = 'Leave without logging? This shot will be lost.';

export default function ShotLogForm({
  coffees: allCoffees,
  grinders,
  profiles,
  defaultCoffeeId,
  basedOn,
  copyYield = false,
  onSaved,
}: Props) {
  const { machines, active } = useMachines();
  // A finished coffee stays only when the form was opened on it or one of its shots.
  const coffees = openCoffees(allCoffees, defaultCoffeeId ?? basedOn?.coffeeId);
  const usable = profiles.filter((p) => p.profile);

  const [machineId, setMachineId] = useState(basedOn?.machineId ?? active?.id ?? '');
  const machine = machines.find((m) => m.id === machineId) ?? null;
  const profiling = (machine ?? active)?.capabilities.profiling ?? 'none';

  const initialProfile =
    profiling === 'none'
      ? null
      : (usable.find((p) => p.id === basedOn?.profileId) ?? (basedOn ? null : usable[0]) ?? null);
  const initialC = basedOn?.brewTempC ?? initialProfile?.profile.brewTempC ?? 93;
  // What the form opened with, so leaving after any change asks first.
  const [initial] = useState(() => ({
    machineId,
    coffeeId: defaultCoffeeId ?? basedOn?.coffeeId ?? coffees[0]?.id ?? '',
    grinderId: basedOn?.grinderId ?? grinders.find((g) => g.isDefault)?.id ?? grinders[0]?.id ?? '',
    profileId: initialProfile?.id ?? '',
    grindSetting: String(basedOn?.grindSetting ?? ''),
    doseG: String(basedOn?.doseG ?? initialProfile?.profile.doseG ?? 18),
    // Weighed every time, like the time below, so a following shot copies it only when asked.
    yieldGrams: basedOn
      ? copyYield
        ? String(basedOn.yieldG)
        : ''
      : String(initialProfile ? yieldG(initialProfile.profile) : 36),
    brewTempF: String(roundF(initialC)),
  }));

  const [coffeeId, setCoffeeId] = useState(initial.coffeeId);
  const [grinderId, setGrinderId] = useState(initial.grinderId);
  const [profileId, setProfileId] = useState(initial.profileId);
  const [grindSetting, setGrindSetting] = useState(initial.grindSetting);
  const [doseG, setDoseG] = useState(initial.doseG);
  const [yieldGrams, setYieldGrams] = useState(initial.yieldGrams);
  // Measured every time, so never copied: a copied time would feed the coach a number nobody read.
  const [shotTimeS, setShotTimeS] = useState('');
  // Celsius is what's stored; °F is only how it's shown, so an untouched value saves exactly.
  const [brewTemp, setBrewTemp] = useState<{ c: number | null; f: string }>({
    c: initialC,
    f: initial.brewTempF,
  });
  const brewTempF = brewTemp.f;
  const [taste, setTaste] = useState<number | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [flavourNotes, setFlavourNotes] = useState('');
  const [notes, setNotes] = useState('');
  // A first shot has no recipe to copy, so it starts open.
  const [recipeOpen, setRecipeOpen] = useState(!basedOn && !initialProfile);
  const [notesOpen, setNotesOpen] = useState(false);
  const [timeMissing, setTimeMissing] = useState(false);
  const timeInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const record = usable.find((p) => p.id === profileId) ?? null;
  const grinder = grinders.find((g) => g.id === grinderId) ?? null;
  const tempRange = (machine ?? active)?.limits.tempC ?? { min: 0, max: 130 };
  const setting = Number(grindSetting);
  const microns =
    grinder && grindSetting !== '' && Number.isFinite(setting)
      ? Math.round(settingToMicrons(grinder, setting))
      : null;
  const grindProblem = grinder && grindSetting !== '' ? grindSettingError(grinder, setting) : null;

  const dose = Number(doseG) || 0;
  const out = Number(yieldGrams) || 0;
  const ratioText = dose > 0 && out > 0 ? `1:${(out / dose).toFixed(1)}` : null;

  const edited =
    shotTimeS !== '' ||
    taste != null ||
    rating != null ||
    flavourNotes !== '' ||
    notes !== '' ||
    grindSetting !== initial.grindSetting ||
    coffeeId !== initial.coffeeId ||
    grinderId !== initial.grinderId ||
    machineId !== initial.machineId ||
    profileId !== initial.profileId ||
    doseG !== initial.doseG ||
    yieldGrams !== initial.yieldGrams ||
    brewTempF !== initial.brewTempF;
  useLeaveGuard(edited && !busy, LEAVE_MESSAGE);

  function applyProfile(pid: string) {
    setProfileId(pid);
    const p = usable.find((x) => x.id === pid)?.profile;
    if (!p) return;
    setDoseG(String(p.doseG));
    setYieldGrams(String(yieldG(p)));
    setBrewTemp({ c: p.brewTempC, f: String(roundF(p.brewTempC)) });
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
      // Pre-infusion is part of the profile, not something read off the shot.
      const pre = record?.profile.stages.find((s) => s.kind === 'preinfusion');
      const res = await api<{ shot: Shot; suggestion: Suggestion }>('/shots', {
        method: 'POST',
        body: {
          coffeeId: coffeeId || null,
          grinderId: grinderId || null,
          machineId: machineId || null,
          profileId: record?.id ?? null,
          grindSetting: grindSetting === '' ? null : Number(grindSetting),
          doseG: Number(doseG),
          yieldG: Number(yieldGrams),
          shotTimeS: Number(shotTimeS),
          preInfusionS: record ? (pre?.durationS ?? 0) : null,
          brewTempC: brewTemp.c,
          wdt: true,
          rating,
          tasteBalance: taste,
          flavourNotes: flavourNotes
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          notes: notes || null,
        },
      });
      onSaved(res.shot, res.suggestion);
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
    brewTempF !== '' ? `${brewTempF} °F` : null,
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
        {basedOn ? null : coffeeField}

        <div className="shot-log-head">
          <h2 id="log-grind">Grind</h2>
          {grinders.length > 1 ? (
            <select
              className="shot-log-grinder"
              aria-label="Grinder"
              value={grinderId}
              onChange={(e) => setGrinderId(e.target.value)}
            >
              {grinders.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          ) : grinder ? (
            <span className="small faint">{grinder.name}</span>
          ) : null}
        </div>
        <GrindDial
          grinder={grinder}
          value={grindSetting}
          onChange={setGrindSetting}
          microns={microns}
          problem={grindProblem}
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
                  ? "Skip this if you don't know."
                  : null}
              {grinder ? null : (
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
        <h2 id="log-pull">The pull</h2>
        <div className="shot-log-figures">
          <Field
            label="Time (s)"
            hint={
              timeMissing ? (
                <span className="shot-log-missing">Type the time off your timer.</span>
              ) : basedOn ? (
                <>
                  Pre-infusion included ·{' '}
                  <span className="nowrap">
                    last <span className="mono">{fmt(basedOn.shotTimeS)}</span>
                  </span>
                </>
              ) : (
                'From start to stop, pre-infusion included.'
              )
            }
          >
            <input
              className="shot-log-figure"
              type="number"
              inputMode="decimal"
              step="0.1"
              min="1"
              ref={timeInput}
              value={shotTimeS}
              onChange={(e) => {
                setShotTimeS(e.target.value);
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
                  Ratio <span className="mono">{ratioText}</span>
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
            <input
              className="shot-log-figure"
              type="number"
              inputMode="decimal"
              step="0.1"
              min="1"
              value={yieldGrams}
              onChange={(e) => setYieldGrams(e.target.value)}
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
          {basedOn ? coffeeField : null}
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
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                value={doseG}
                onChange={(e) => setDoseG(e.target.value)}
                required
              />
            </Field>
            <Field
              label="Temperature (°F)"
              hint={`${roundF(tempRange.min)}–${roundF(tempRange.max)} °F on this machine`}
            >
              <input
                type="number"
                inputMode="numeric"
                step="1"
                min={roundF(tempRange.min)}
                max={roundF(tempRange.max)}
                value={brewTempF}
                onChange={(e) =>
                  setBrewTemp({
                    c: e.target.value === '' ? null : fToC(Number(e.target.value)),
                    f: e.target.value,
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
        className="btn btn-primary btn-lg shot-log-submit"
        disabled={busy || grindProblem != null}
      >
        {busy ? 'Saving…' : 'Log shot'}
      </button>
    </form>
  );
}
