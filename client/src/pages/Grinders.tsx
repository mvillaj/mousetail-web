import { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { SlidersHorizontal } from 'lucide-react';
import {
  BUILT_IN_GRINDERS,
  GRINDERS_BY_ID,
  calibrateFromTwoPoints,
  convertSetting,
  grindBucket,
  grindSettingError,
  settingToMicrons,
  snapToScale,
  specToUserGrinder,
  type BurrType,
  type CalibrationSource,
  type Grinder,
  type GrinderCalibration,
  type GrinderSpec,
} from '@brewlab/shared';
import { api, useApi } from '../lib/api';
import EquipmentCardHead from '../components/EquipmentCardHead';
import { useToast } from '../components/Toast';
import { Banner, DecimalInput, Empty, Field, Modal, Segmented, Skeleton } from '../components/ui';
import { Meter } from '../components/charts';

const CALIBRATION_STATUS: Record<CalibrationSource, string> = {
  measured: 'Measured',
  community: 'Community',
  estimated: 'Estimated',
};

// A two-point calibration rarely divides evenly.
const round = (n: number, decimals: number) => Number(n.toFixed(decimals));

// A catalogue grinder is saved with its spec's note; the card shows the short one where there is one.
function cardNote(g: Grinder) {
  const spec = g.builtInId ? GRINDERS_BY_ID[g.builtInId] : undefined;
  return g.notes === spec?.notes ? (spec?.shortNotes ?? g.notes) : g.notes;
}

function GrinderCard({
  grinder: g,
  isDefault,
  onMakeDefault,
  onRemove,
  onEdit,
  onCalibrate,
}: {
  grinder: Grinder;
  isDefault: boolean;
  onMakeDefault: () => void;
  onRemove: () => void;
  onEdit?: () => void;
  onCalibrate: () => void;
}) {
  const spec = g.builtInId ? GRINDERS_BY_ID[g.builtInId] : undefined;
  const espresso = spec?.espressoRange;
  const note = cardNote(g);
  const { umPerUnit, interceptUm, source } = g.calibration;
  const meta = [
    `${g.burrType ?? 'unknown'} burrs`,
    spec?.burrSizeMm ? `${spec.burrSizeMm} mm` : null,
    `${g.scale.min}–${g.scale.max} ${g.scale.unitLabel}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <article className="equipment-card">
      <EquipmentCardHead
        kind="grinder"
        name={g.name}
        meta={meta}
        isDefault={isDefault}
        onMakeDefault={onMakeDefault}
        onEdit={onEdit}
        onRemove={onRemove}
      />

      <div className="equipment-card-section">
        <div className="equipment-card-spec">
          <h3>Micron model</h3>
          <span aria-hidden="true">·</span>
          <span className="calibration-status" data-source={source}>
            {CALIBRATION_STATUS[source]}
          </span>
        </div>
        <dl className="equipment-card-readout even">
          <div>
            <dt>Per dial unit</dt>
            <dd>
              {round(umPerUnit, 2)}
              <span className="unit">µm</span>
            </dd>
          </div>
          <div>
            <dt>Offset</dt>
            <dd>
              {round(interceptUm, 0)}
              <span className="unit">µm</span>
            </dd>
          </div>
          {espresso ? (
            <div>
              <dt>Espresso range</dt>
              <dd>
                {espresso[0]}–{espresso[1]}
                <span className="unit">{g.scale.unitLabel}</span>
              </dd>
              <dd className="secondary">
                {Math.round(settingToMicrons(g, espresso[0]))}–
                {Math.round(settingToMicrons(g, espresso[1]))} µm
              </dd>
            </div>
          ) : null}
        </dl>

        {note ? <p className="equipment-card-note">{note}</p> : null}
      </div>

      <div className="equipment-card-foot">
        <button className="btn btn-sm" aria-label={`Calibrate ${g.name}`} onClick={onCalibrate}>
          <SlidersHorizontal aria-hidden="true" />
          Calibrate
        </button>
      </div>
    </article>
  );
}

export default function Grinders() {
  const grinders = useApi<Grinder[]>('/grinders');
  const toast = useToast();
  // When Add was opened, so a late save closes only the dialog it came from.
  const [adding, setAdding] = useState<number | null>(null);
  const [editing, setEditing] = useState<Grinder | null>(null);
  const [calibrating, setCalibrating] = useState<Grinder | null>(null);

  const list = grinders.data ?? [];
  // The grinder a new shot falls back to is the default in practice, flagged or not.
  const defaultId = (list.find((g) => g.isDefault) ?? list[0])?.id;

  async function change(failed: string, request: () => Promise<unknown>) {
    try {
      await request();
    } catch (err) {
      toast({
        kind: 'error',
        title: failed,
        description: err instanceof Error ? err.message : undefined,
      });
      return;
    }
    void grinders.reload();
  }

  async function remove(g: Grinder) {
    // The server keeps the shots and clears their grinder.
    const shots = 'Shots ground on it stay in your log, without a grinder.';
    if (!window.confirm(`Remove “${g.name}”? This cannot be undone. ${shots}`)) return;
    await change('Grinder not removed', () => api(`/grinders/${g.id}`, { method: 'DELETE' }));
  }

  async function makeDefault(g: Grinder) {
    await change('Default not changed', () =>
      api(`/grinders/${g.id}`, { method: 'PATCH', body: { isDefault: true } }),
    );
  }

  return (
    <>
      <div className="page-head spread">
        <div>
          <h1>Grinders</h1>
          <p>Manage your grinders and calibrate their grind settings.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setAdding(Date.now())}>
          Add grinder
        </button>
      </div>

      {grinders.data && grinders.error ? (
        <div className="mb-4">
          <Banner kind="bad">
            Couldn't refresh your grinders, so this list may be out of date: {grinders.error}
          </Banner>
        </div>
      ) : null}

      {list.length >= 2 ? <Converter grinders={list} /> : null}

      {grinders.data == null ? (
        grinders.error ? (
          <Banner kind="bad">Couldn't load your grinders: {grinders.error}</Banner>
        ) : (
          <Skeleton label="Loading grinders" className="card" />
        )
      ) : list.length ? (
        <div className="grid equipment-cards">
          {list.map((g) => (
            <GrinderCard
              key={g.id}
              grinder={g}
              isDefault={g.id === defaultId}
              onMakeDefault={() => void makeDefault(g)}
              onRemove={() => void remove(g)}
              // A catalogue grinder's dial is known, and our corrections to it rely on that.
              onEdit={g.builtInId ? undefined : () => setEditing(g)}
              onCalibrate={() => setCalibrating(g)}
            />
          ))}
        </div>
      ) : (
        <Empty title="No grinders yet">Add the one sitting next to your machine.</Empty>
      )}

      <AnimatePresence>
        {adding != null ? (
          <Modal key={adding} title="Add a grinder" onClose={() => setAdding(null)} wide>
            <AddGrinder
              onSaved={() => {
                setAdding((open) => (open === adding ? null : open));
                void grinders.reload();
              }}
            />
          </Modal>
        ) : null}
      </AnimatePresence>

      {/* Keyed by grinder, since a dialog reopened during its exit keeps its state. */}
      <AnimatePresence>
        {editing ? (
          <Modal
            key={editing.id}
            title={`Edit ${editing.name}`}
            onClose={() => setEditing(null)}
            wide
          >
            <EditGrinder
              grinder={editing}
              onSaved={() => {
                setEditing((open) => (open?.id === editing.id ? null : open));
                void grinders.reload();
              }}
            />
          </Modal>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {calibrating ? (
          <Modal
            key={calibrating.id}
            title={`Calibrate ${calibrating.name}`}
            onClose={() => setCalibrating(null)}
          >
            <Calibrate
              grinder={calibrating}
              onSaved={() => {
                setCalibrating((open) => (open?.id === calibrating.id ? null : open));
                void grinders.reload();
              }}
            />
          </Modal>
        ) : null}
      </AnimatePresence>
    </>
  );
}

// The headline feature: "I know 4 on the Opus — what is that on the hand grinder?"
function Converter({ grinders }: { grinders: Grinder[] }) {
  const [fromId, setFromId] = useState<string | null>(null);
  const [toId, setToId] = useState<string | null>(null);
  const [setting, setSetting] = useState('4');

  // Until one is picked, or once the picked one is removed: the default into the next on the shelf.
  const first = grinders.find((g) => g.isDefault) ?? grinders[0];
  const from = grinders.find((g) => g.id === fromId) ?? first;
  const to =
    grinders.find((g) => g.id === toId) ?? grinders.find((g) => g.id !== first.id) ?? first;

  const problem = setting === '' ? null : grindSettingError(from, Number(setting));
  const result = setting === '' || problem ? null : convertSetting(from, Number(setting), to);

  return (
    <section className="equipment-panel" aria-labelledby="grind-translator">
      <div className="equipment-panel-head">
        <h2 id="grind-translator" className="equipment-card-name">
          Grind translator
        </h2>
        <p className="equipment-card-meta">Approximate — calibrate for better numbers</p>
      </div>

      <div className="grid grid-3">
        <Field label="From">
          <select value={from.id} onChange={(e) => setFromId(e.target.value)}>
            {grinders.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`Setting (${from.scale.unitLabel})`}>
          <DecimalInput
            step={from.scale.step}
            min={from.scale.min}
            max={from.scale.max}
            value={setting}
            onChange={setSetting}
          />
        </Field>
        <Field label="To">
          <select value={to.id} onChange={(e) => setToId(e.target.value)}>
            {grinders.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {problem ? (
        <div className="mt-3">
          <Banner kind="bad">{problem}</Banner>
        </div>
      ) : null}

      {result ? (
        <>
          <div className="row-wrap mt-4 align-baseline">
            <span className="mono readout">{result.setting}</span>
            <span className="dim">
              {to.scale.unitLabel} on the {to.name}
            </span>
          </div>
          <p className="equipment-card-meta">
            ≈ {result.microns} µm · {grindBucket(result.microns)} ·{' '}
            <span className="calibration-status" data-source={result.confidence}>
              {CALIBRATION_STATUS[result.confidence]}
            </span>
          </p>

          <div className="mt-3">
            <Meter value={result.microns} min={120} max={700} />
            <div className="equipment-panel-scale">
              <span>120 µm</span>
              <span>espresso window 200–400 µm</span>
              <span>700 µm</span>
            </div>
          </div>

          {result.outOfRange ? (
            <div className="mt-3">
              <Banner kind="bad">
                That grind is off the end of the {to.name}'s dial — clamped to {result.setting}. The
                two grinders do not overlap here.
              </Banner>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

const ADJUSTMENTS = [
  { value: 'stepped', label: 'Stepped' },
  { value: 'stepless', label: 'Stepless' },
] as const;
type Adjustment = (typeof ADJUSTMENTS)[number]['value'];

const BURR_TYPES: { value: BurrType; label: string }[] = [
  { value: 'unknown', label: 'Not sure' },
  { value: 'conical', label: 'Conical' },
  { value: 'flat', label: 'Flat' },
];

// The custom form's fields as typed, so a half-written number isn't lost.
interface CustomDraft {
  name: string;
  adjustment: Adjustment;
  burrType: BurrType;
  unitLabel: string;
  min: string;
  max: string;
  step: string;
  umPerUnit: string;
  interceptUm: string;
}

const NEW_CUSTOM: CustomDraft = {
  name: '',
  adjustment: 'stepped',
  burrType: 'unknown',
  unitLabel: 'clicks',
  min: '0',
  max: '40',
  step: '1',
  umPerUnit: '25',
  interceptUm: '150',
};

// Significant digits rather than decimals, so a finely marked dial's small figures survive.
// Calibrating can leave float dust where zero belongs, which would print as "1.11e-16".
const shownMicrons = (n: number) => String(Math.abs(n) < 1e-6 ? 0 : Number(n.toPrecision(4)));

const draftOf = (g: Grinder): CustomDraft => ({
  name: g.name,
  adjustment: g.scale.kind === 'stepless' ? 'stepless' : 'stepped',
  burrType: BURR_TYPES.find((b) => b.value === g.burrType)?.value ?? 'unknown',
  unitLabel: g.scale.unitLabel,
  min: String(g.scale.min),
  max: String(g.scale.max),
  step: String(g.scale.step),
  umPerUnit: shownMicrons(g.calibration.umPerUnit),
  interceptUm: shownMicrons(g.calibration.interceptUm),
});

const limitsFilled = (d: CustomDraft) => d.min !== '' && d.max !== '';
const limitsReversed = (d: CustomDraft) => limitsFilled(d) && Number(d.min) >= Number(d.max);
const draftReady = (d: CustomDraft) =>
  d.name.trim() !== '' &&
  d.unitLabel.trim() !== '' &&
  limitsFilled(d) &&
  !limitsReversed(d) &&
  Number(d.step) > 0 &&
  Number(d.umPerUnit) !== 0 &&
  d.interceptUm !== '';

const draftDial = (d: CustomDraft) => ({
  name: d.name,
  burrType: d.burrType,
  scale: {
    kind: d.adjustment,
    min: Number(d.min),
    max: Number(d.max),
    step: Number(d.step),
    unitLabel: d.unitLabel,
  },
});

const draftCalibration = (d: CustomDraft): GrinderCalibration => ({
  umPerUnit: Number(d.umPerUnit),
  interceptUm: Number(d.interceptUm),
  source: 'estimated',
});

function CustomGrinderFields({
  draft,
  onChange,
}: {
  draft: CustomDraft;
  onChange: (next: CustomDraft) => void;
}) {
  const set = (change: Partial<CustomDraft>) => onChange({ ...draft, ...change });

  return (
    <>
      <Field label="Name">
        <input
          value={draft.name}
          onChange={(e) => set({ name: e.target.value })}
          placeholder="Shop grinder"
        />
      </Field>
      <div className="grid grid-2">
        <Field
          label="Adjustment"
          hint={
            draft.adjustment === 'stepless'
              ? 'Log any number from min to max.'
              : 'Log only settings that land on a step.'
          }
        >
          <Segmented
            options={ADJUSTMENTS}
            value={draft.adjustment}
            onChange={(adjustment) => set({ adjustment })}
          />
        </Field>
        <Field label="Burrs">
          <Segmented
            options={BURR_TYPES}
            value={draft.burrType}
            onChange={(burrType) => set({ burrType })}
          />
        </Field>
      </div>
      {/* A phone's decimal keypad has no minus key, and all but the step can be negative. */}
      <div className="grid grid-4">
        <Field label="Unit label">
          <input value={draft.unitLabel} onChange={(e) => set({ unitLabel: e.target.value })} />
        </Field>
        <Field label="Min">
          <DecimalInput inputMode="text" value={draft.min} onChange={(min) => set({ min })} />
        </Field>
        <Field label="Max">
          <DecimalInput inputMode="text" value={draft.max} onChange={(max) => set({ max })} />
        </Field>
        <Field label={draft.adjustment === 'stepless' ? '− / + moves by' : 'Step'}>
          <DecimalInput step="0.1" value={draft.step} onChange={(step) => set({ step })} />
        </Field>
      </div>
      {limitsReversed(draft) ? <Banner kind="bad">The min must be below the max.</Banner> : null}
      <div className="grid grid-2">
        <Field
          label="µm per dial unit"
          hint={
            draft.burrType === 'conical'
              ? "The maker's figure is usually burr travel. On conical burrs the grind changes by about half that, or less."
              : 'Rough is fine — calibrate later.'
          }
        >
          <DecimalInput
            inputMode="text"
            askThousands
            step="0.1"
            value={draft.umPerUnit}
            onChange={(umPerUnit) => set({ umPerUnit })}
          />
        </Field>
        <Field label="µm at setting zero">
          <DecimalInput
            inputMode="text"
            askThousands
            value={draft.interceptUm}
            onChange={(interceptUm) => set({ interceptUm })}
          />
        </Field>
      </div>
    </>
  );
}

function AddGrinder({ onSaved }: { onSaved: () => void }) {
  const [mode, setMode] = useState<'catalog' | 'custom'>('catalog');
  const [specId, setSpecId] = useState(BUILT_IN_GRINDERS[0].id);
  const [error, setError] = useState<string | null>(null);
  const [custom, setCustom] = useState(NEW_CUSTOM);
  const [saving, setSaving] = useState(false);

  async function save() {
    setError(null);
    setSaving(true);
    try {
      if (mode === 'catalog') {
        const spec = BUILT_IN_GRINDERS.find((s) => s.id === specId) as GrinderSpec;
        const g = specToUserGrinder(spec);
        await api('/grinders', {
          method: 'POST',
          body: { ...g, burrType: spec.burrType, notes: spec.notes ?? null },
        });
      } else {
        await api('/grinders', {
          method: 'POST',
          body: { builtInId: null, ...draftDial(custom), calibration: draftCalibration(custom) },
        });
      }
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  const spec = BUILT_IN_GRINDERS.find((s) => s.id === specId)!;

  return (
    <div className="stack">
      <div className="segmented">
        <button className={mode === 'catalog' ? 'on' : ''} onClick={() => setMode('catalog')}>
          From the catalogue
        </button>
        <button className={mode === 'custom' ? 'on' : ''} onClick={() => setMode('custom')}>
          Custom grinder
        </button>
      </div>

      {mode === 'catalog' ? (
        <>
          <Field label="Grinder">
            <select value={specId} onChange={(e) => setSpecId(e.target.value)}>
              {BUILT_IN_GRINDERS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.brand} {s.model} {s.handPowered ? '(hand)' : ''}
                </option>
              ))}
            </select>
          </Field>
          <div className="card tight">
            <div className="row-wrap small">
              <span className="tag">{spec.burrType} burrs</span>
              {spec.burrSizeMm ? <span className="tag mono">{spec.burrSizeMm} mm</span> : null}
              <span className="tag mono">
                {spec.scale.min}–{spec.scale.max} {spec.scale.unitLabel}
              </span>
              <span className="tag mono">{spec.calibration.umPerUnit} µm / dial unit</span>
              <span className={`tag ${spec.calibration.source === 'measured' ? 'good' : ''}`}>
                {spec.calibration.source}
              </span>
            </div>
            {spec.notes ? <p className="small dim mb-0 mt-2">{spec.notes}</p> : null}
          </div>
        </>
      ) : (
        <CustomGrinderFields draft={custom} onChange={setCustom} />
      )}

      {error ? <Banner kind="bad">{error}</Banner> : null}

      <div>
        <button
          className="btn btn-primary"
          onClick={save}
          disabled={saving || (mode === 'custom' && !draftReady(custom))}
        >
          Add to my shelf
        </button>
      </div>
    </div>
  );
}

function EditGrinder({ grinder, onSaved }: { grinder: Grinder; onSaved: () => void }) {
  const [initial] = useState(() => draftOf(grinder));
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // The fields show rounded numbers, so an untouched calibration is left out rather than resaved.
  const recalibrated =
    draft.umPerUnit !== initial.umPerUnit || draft.interceptUm !== initial.interceptUm;

  async function save() {
    setError(null);
    setSaving(true);
    try {
      await api(`/grinders/${grinder.id}`, {
        method: 'PATCH',
        body: {
          ...draftDial(draft),
          ...(recalibrated ? { calibration: draftCalibration(draft) } : {}),
        },
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="stack">
      <p className="small dim m-0">
        Shots you've logged keep their settings and µm. If the numbers on the dial now mean
        something else, add a new grinder instead.
      </p>

      <CustomGrinderFields draft={draft} onChange={setDraft} />

      {recalibrated && grinder.calibration.source === 'measured' ? (
        <Banner>Saving replaces your calibration with these µm figures.</Banner>
      ) : null}
      {error ? <Banner kind="bad">{error}</Banner> : null}

      <div>
        <button className="btn btn-primary" onClick={save} disabled={saving || !draftReady(draft)}>
          Save changes
        </button>
      </div>
    </div>
  );
}

// A line through two well-known settings beats our estimate.
function Calibrate({ grinder, onSaved }: { grinder: Grinder; onSaved: () => void }) {
  const [a, setA] = useState({
    setting: String(snapToScale(grinder, grinder.scale.min + grinder.scale.step * 2)),
    microns: '250',
  });
  const [b, setB] = useState({
    setting: String(snapToScale(grinder, grinder.scale.min + grinder.scale.step * 10)),
    microns: '450',
  });
  const [error, setError] = useState<string | null>(null);

  const filled = [a.setting, a.microns, b.setting, b.microns].every((v) => v !== '');
  const distinct =
    Number(a.setting) !== Number(b.setting) && Number(a.microns) !== Number(b.microns);
  const preview =
    filled && distinct
      ? calibrateFromTwoPoints(
          { setting: Number(a.setting), microns: Number(a.microns) },
          { setting: Number(b.setting), microns: Number(b.microns) },
        )
      : null;

  async function save() {
    if (!preview) return;
    try {
      await api(`/grinders/${grinder.id}`, { method: 'PATCH', body: { calibration: preview } });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="stack">
      <p className="small dim m-0">
        Give two settings you have a feel for and the particle size each behaves like. Espresso
        lands around 200–400 µm; a good pour over is 600–800 µm. The line through your two points
        replaces our estimate.
      </p>

      {[
        { label: 'Reference point A', state: a, set: setA },
        { label: 'Reference point B', state: b, set: setB },
      ].map(({ label, state, set }) => (
        <div key={label} className="grid grid-2">
          <Field label={`${label} — setting`}>
            <DecimalInput
              step={grinder.scale.step}
              value={state.setting}
              onChange={(setting) => set({ ...state, setting })}
            />
          </Field>
          <Field label="behaves like (µm)">
            <DecimalInput
              askThousands
              step="10"
              value={state.microns}
              onChange={(microns) => set({ ...state, microns })}
            />
          </Field>
        </div>
      ))}

      {preview ? (
        <Banner kind="good">
          <span className="mono">
            {preview.umPerUnit.toFixed(1)} µm per {grinder.scale.unitLabel.replace(/s$/, '')}
            {preview.interceptUm ? `, ${preview.interceptUm.toFixed(0)} µm at zero` : ''}
          </span>
          {' — was '}
          <span className="mono">{round(grinder.calibration.umPerUnit, 2)} µm</span>
        </Banner>
      ) : (
        <Banner kind="bad">Give two different settings, each with a different size.</Banner>
      )}

      {error ? <Banner kind="bad">{error}</Banner> : null}

      <div>
        <button className="btn btn-primary" onClick={save} disabled={!preview}>
          Save calibration
        </button>
      </div>
    </div>
  );
}
