import type { ReactNode, Ref } from 'react';
import { Link } from 'react-router-dom';
import {
  formatRatio,
  shownTemp,
  totalDurationS,
  yieldG,
  type BrewProfileRecord,
} from '@brewlab/shared';
import { ProfileCurve, curveBarFraction, timeTicks } from './charts';
import { useTempUnit } from '../hooks/useTempUnit';

// A recipe sheet built around its pressure curve. The page sets `curveH` and `span` for the whole grid.
// `to` opens the profile, `subtitle` sits under its name, `actions` beside it, and `foot` closes the sheet.
export default function ProfileRecipeCard({
  record,
  to,
  subtitle,
  actions,
  foot,
  plotRef,
  curveH,
  span,
}: {
  record: BrewProfileRecord;
  to: string;
  subtitle: ReactNode;
  actions?: ReactNode;
  foot?: ReactNode;
  plotRef?: Ref<HTMLDivElement>;
  curveH: number;
  span: number;
}) {
  const p = record;
  const tempUnit = useTempUnit();
  return (
    <article className="profile-recipe">
      <div className="profile-recipe-head">
        <h2 className="profile-recipe-name">
          <Link to={to}>{p.name}</Link>
        </h2>
        {actions}
      </div>
      <p className="profile-recipe-source">{subtitle}</p>

      <div className="profile-recipe-plot" ref={plotRef}>
        <div className="profile-recipe-axis" aria-hidden="true">
          {[3, 6, 9].map((bar) => (
            <span key={bar} style={{ top: `${curveBarFraction(bar, curveH) * 100}%` }}>
              {bar}
            </span>
          ))}
          <span
            className="profile-recipe-unit"
            style={{ top: `${curveBarFraction(0, curveH) * 100}%` }}
          >
            bar
            {p.profile.stages[0]?.kind === 'preinfusion' ? <em>ml/s</em> : null}
          </span>
        </div>
        <div>
          <ProfileCurve profile={p.profile} height={curveH} spanS={span} bare />
          <div className="profile-recipe-ticks" aria-hidden="true">
            {timeTicks(span).map((t) => (
              <span
                key={t}
                style={{ left: `${(t / span) * 100}%` }}
                data-edge={t === 0 ? 'start' : t === span ? 'end' : undefined}
              >
                {t}s
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="profile-recipe-readout">
        <dl>
          <div>
            <dt>Temperature</dt>
            <dd>
              {shownTemp(p.profile.brewTempC, tempUnit)}
              <span className="unit">°{tempUnit}</span>
            </dd>
          </div>
          <div>
            <dt>Dose → yield</dt>
            <dd>
              {p.profile.doseG}
              <span className="profile-recipe-arrow">→</span>
              {yieldG(p.profile)}
              <span className="unit">g</span>
            </dd>
          </div>
          <div>
            <dt>Duration</dt>
            <dd>
              {totalDurationS(p.profile)}
              <span className="unit">s</span>
            </dd>
          </div>
          <div>
            <dt>Ratio</dt>
            <dd>{formatRatio(p.profile.ratio)}</dd>
          </div>
        </dl>
      </div>

      {p.description ? <p className="profile-recipe-note">{p.description}</p> : null}

      {foot ? <div className="profile-recipe-foot">{foot}</div> : null}
    </article>
  );
}
