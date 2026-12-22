import { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Check, Minus, Trash2, Waves } from 'lucide-react';
import {
  BUILT_IN_MACHINES,
  MACHINES_BY_ID,
  specToUserMachine,
  type Machine,
  type MachineSpec,
} from '@brewlab/shared';
import { api } from '../lib/api';
import { useMachines } from '../lib/machines';
import CardMenu, { type CardMenuItem } from '../components/CardMenu';
import { FellowMark } from '../components/NavIcons';
import { useToast } from '../components/Toast';
import { Banner, Empty, Field, Modal } from '../components/ui';
import { fToC, roundF } from '../lib/format';

// A catalogue machine is saved with its spec's note, which the footer already says in fewer words.
function ownNote(m: Machine) {
  const catalogueNote = m.builtInId ? MACHINES_BY_ID[m.builtInId]?.notes : undefined;
  return m.notes === catalogueNote ? null : m.notes;
}

function MachineCard({
  machine: m,
  isDefault,
  onMakeDefault,
  onRemove,
}: {
  machine: Machine;
  isDefault: boolean;
  onMakeDefault: () => void;
  onRemove: () => void;
}) {
  const note = ownNote(m);
  const items: CardMenuItem[] = [
    { label: 'Remove', icon: Trash2, onSelect: onRemove, danger: true },
  ];
  if (!isDefault) items.unshift({ label: 'Make default', icon: Check, onSelect: onMakeDefault });

  return (
    <article className="machine-card">
      <div className="machine-card-head">
        <div>
          <h2 className="machine-card-name">{m.name}</h2>
          {isDefault ? (
            <p className="machine-card-default">
              <Check aria-hidden="true" />
              Default machine
            </p>
          ) : null}
        </div>
        <CardMenu label={`More for ${m.name}`} items={items} />
      </div>

      <div>
        <dl className="machine-card-readout">
          <div>
            <dt>Temperature range</dt>
            <dd>
              {roundF(m.limits.tempC.min)}–{roundF(m.limits.tempC.max)}
              <span className="unit">°F</span>
            </dd>
          </div>
          <div>
            <dt>Max pressure</dt>
            <dd>
              {m.limits.maxPressureBar}
              <span className="unit">bar</span>
            </dd>
          </div>
        </dl>

        {note ? <p className="machine-card-note">{note}</p> : null}
      </div>

      <ul className="machine-card-foot">
        <li>
          {m.capabilities.profiling === 'pressure' ? (
            <>
              <Waves aria-hidden="true" />
              Pressure profiling
            </>
          ) : (
            <>
              <Minus aria-hidden="true" />
              No pressure profiling
            </>
          )}
        </li>
        {/* What the machine can work with; whether an account is connected is the Fellow page's to say. */}
        {m.capabilities.cloud === 'fellow' ? (
          <li>
            <FellowMark animate={false} />
            Supports Fellow integration
          </li>
        ) : null}
      </ul>
    </article>
  );
}

export default function Machines() {
  const { machines, active, reload } = useMachines();
  const toast = useToast();
  const [adding, setAdding] = useState(false);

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
    void reload();
  }

  async function remove(m: Machine) {
    // The server keeps the shots and clears their machine.
    const shots = 'Shots pulled on it stay in your log, without a machine.';
    if (!window.confirm(`Remove “${m.name}”? This cannot be undone. ${shots}`)) return;
    await change('Machine not removed', () => api(`/machines/${m.id}`, { method: 'DELETE' }));
  }

  async function makeDefault(m: Machine) {
    await change('Default not changed', () =>
      api(`/machines/${m.id}`, { method: 'PATCH', body: { isDefault: true } }),
    );
  }

  return (
    <>
      <div className="page-head spread">
        <div>
          <h1>Machines</h1>
          <p>Manage the machines you brew with.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setAdding(true)}>
          Add machine
        </button>
      </div>

      {machines.length ? (
        <div className="grid machine-cards">
          {machines.map((m) => (
            <MachineCard
              key={m.id}
              machine={m}
              // The machine the app falls back to is the default in practice, flagged or not.
              isDefault={m.id === active?.id}
              onMakeDefault={() => void makeDefault(m)}
              onRemove={() => void remove(m)}
            />
          ))}
        </div>
      ) : (
        <Empty title="No machines yet">Add the one you actually pull shots on.</Empty>
      )}

      <AnimatePresence>
        {adding ? (
          <Modal key="adding" title="Add a machine" onClose={() => setAdding(false)} wide>
            <AddMachine
              onSaved={() => {
                setAdding(false);
                void reload();
              }}
            />
          </Modal>
        ) : null}
      </AnimatePresence>
    </>
  );
}

function AddMachine({ onSaved }: { onSaved: () => void }) {
  const [mode, setMode] = useState<'catalog' | 'custom'>('catalog');
  const [specId, setSpecId] = useState(BUILT_IN_MACHINES[0].id);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [custom, setCustom] = useState({
    name: '',
    tempMin: '176',
    tempMax: '221',
    maxPressureBar: '15',
    profiling: 'none' as 'none' | 'pressure',
  });

  const spec = BUILT_IN_MACHINES.find((s) => s.id === specId) as MachineSpec;

  const tempsFilled = custom.tempMin !== '' && custom.tempMax !== '';
  const tempsReversed = tempsFilled && Number(custom.tempMin) >= Number(custom.tempMax);
  const customReady = custom.name.trim() !== '' && tempsFilled && !tempsReversed;

  async function save() {
    setError(null);
    setSaving(true);
    try {
      if (mode === 'catalog') {
        const m = specToUserMachine(spec);
        await api('/machines', { method: 'POST', body: { ...m, notes: spec.notes ?? null } });
      } else {
        await api('/machines', {
          method: 'POST',
          body: {
            builtInId: null,
            name: custom.name,
            // Unknown machines get no cloud: there's no vendor API to talk to.
            capabilities: { profiling: custom.profiling, cloud: null },
            limits: {
              tempC: { min: fToC(Number(custom.tempMin)), max: fToC(Number(custom.tempMax)) },
              maxPressureBar: Number(custom.maxPressureBar),
            },
          },
        });
      }
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <div className="stack">
      <div className="segmented">
        <button className={mode === 'catalog' ? 'on' : ''} onClick={() => setMode('catalog')}>
          From the catalogue
        </button>
        <button className={mode === 'custom' ? 'on' : ''} onClick={() => setMode('custom')}>
          Custom machine
        </button>
      </div>

      {mode === 'catalog' ? (
        <>
          <Field label="Machine">
            <select value={specId} onChange={(e) => setSpecId(e.target.value)}>
              {BUILT_IN_MACHINES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.brand} {s.model}
                </option>
              ))}
            </select>
          </Field>
          <div className="card tight">
            <div className="row-wrap small">
              {spec.capabilities.profiling === 'pressure' ? (
                <span className="tag crema">pressure profiling</span>
              ) : (
                <span className="tag">no profiling</span>
              )}
              {spec.capabilities.cloud === 'fellow' ? (
                <span className="tag cool">Fellow account</span>
              ) : null}
              <span className="tag mono">
                {roundF(spec.limits.tempC.min)}–{roundF(spec.limits.tempC.max)} °F
              </span>
              <span className="tag mono">{spec.limits.maxPressureBar} bar</span>
            </div>
            {spec.notes ? <p className="small dim mt-2 mb-0">{spec.notes}</p> : null}
          </div>
        </>
      ) : (
        <>
          <Field label="Name">
            <input
              type="text"
              value={custom.name}
              onChange={(e) => setCustom({ ...custom, name: e.target.value })}
              placeholder="Gaggia Classic"
            />
          </Field>
          <div className="grid grid-3">
            <Field label="Min temp (°F)">
              <input
                type="number"
                value={custom.tempMin}
                onChange={(e) => setCustom({ ...custom, tempMin: e.target.value })}
              />
            </Field>
            <Field label="Max temp (°F)">
              <input
                type="number"
                value={custom.tempMax}
                onChange={(e) => setCustom({ ...custom, tempMax: e.target.value })}
              />
            </Field>
            <Field label="Max pressure (bar)">
              <input
                type="number"
                step="0.1"
                value={custom.maxPressureBar}
                onChange={(e) => setCustom({ ...custom, maxPressureBar: e.target.value })}
              />
            </Field>
          </div>
          {tempsReversed ? (
            <Banner kind="bad">The min temperature must be below the max.</Banner>
          ) : null}
          <Field
            label="Pressure profiling"
            hint="Only turn this on if your machine runs a shot as timed, pressure-targeted phases."
          >
            <select
              value={custom.profiling}
              onChange={(e) =>
                setCustom({ ...custom, profiling: e.target.value as 'none' | 'pressure' })
              }
            >
              <option value="none">No — one pump, one pressure</option>
              <option value="pressure">Yes — timed pressure phases</option>
            </select>
          </Field>
        </>
      )}

      {error ? <Banner kind="bad">{error}</Banner> : null}

      <div className="row">
        <button
          className="btn btn-primary"
          onClick={save}
          disabled={saving || (mode === 'custom' && !customReady)}
        >
          Add to my bench
        </button>
      </div>
    </div>
  );
}
