import type { ReactNode } from 'react';
import { CircleCheck, Coffee, Plus, RotateCcw, Star } from 'lucide-react';
import { usePlaceholderShown } from '../hooks/useDelayPassed';
import ShotGlass, { QualityLegend } from './ShotGlass';

// Each stand-in reuses its component's markup with sample text drawn as a bar, so it takes the real
// one's size at every width and the content lands where the bars were.

// Holds placeholders back so a quick load shows none, then draws them hidden from screen readers and
// out of reach of taps and the keyboard. `immediate` skips the wait. `wholePage` false marks a part
// that loads on its own, which the launch screen does not wait for.
export function Placeholder({
  label,
  immediate = false,
  wholePage = true,
  children,
}: {
  label: string;
  immediate?: boolean;
  wholePage?: boolean;
  children: ReactNode;
}) {
  const shown = usePlaceholderShown({ immediate });
  const pageLoading = wholePage ? '' : undefined;
  if (!shown) return <div role="status" data-page-loading={pageLoading} />;
  return (
    <div role="status" data-page-loading={pageLoading}>
      <p className="sr-only">{label}</p>
      <div aria-hidden="true" inert>
        {children}
      </div>
    </div>
  );
}

// Placeholders for a part of a drawn page. They take their room from the start, so nothing below
// moves, but stay invisible through the delay unless the page's own placeholders were on screen.
// `label` announces the wait; leave it out where another part already does.
export function HeldPlace({ label, children }: { label?: string; children: ReactNode }) {
  const shown = usePlaceholderShown();
  const place = (
    <div
      aria-hidden="true"
      inert
      style={{ display: 'contents', visibility: shown ? undefined : 'hidden' }}
    >
      {children}
    </div>
  );
  if (!label) return place;
  return (
    <div role="status">
      {shown ? <p className="sr-only">{label}</p> : null}
      {place}
    </div>
  );
}

// Sample text sized like a real value; it is hidden and only gives the bar its width and height.
export function SkeletonText({ children }: { children: string }) {
  return <span className="skeleton-text">{children}</span>;
}

// How many items of about `itemHeight` pixels it takes to fill the screen, so there's no gap below
// the placeholders on a tall one.
export function fillScreen(itemHeight: number): number {
  return Math.max(3, Math.ceil(window.innerHeight / itemHeight));
}

// Sample values, varied so the rows don't read as one block repeated.
const SAMPLES = [
  { coffee: 'Ethiopia Guji Hambela', grinder: 'Ode Gen 2', meta: 'Onyx · Ethiopia, Guji · Washed' },
  { coffee: 'Colombia Pink Bourbon', grinder: 'Niche Zero', meta: 'Sey · Colombia, Huila' },
  { coffee: 'House Espresso', grinder: 'Ode Gen 2', meta: 'Local roaster · Blend · Medium roast' },
  { coffee: 'Kenya Kiambu AA', grinder: 'Opus', meta: 'Square Mile · Kenya, Kiambu · Washed' },
];
const sample = (i: number) => SAMPLES[i % SAMPLES.length];

export function CoffeeCardSkeleton({ index, byline = false }: { index: number; byline?: boolean }) {
  return (
    <article className="coffee-card">
      <div className="coffee-card-media">
        <div className="coffee-card-photo skeleton-photo" />
      </div>
      <div className="coffee-card-body">
        <span className="item-title coffee-card-title">
          <SkeletonText>{sample(index).coffee}</SkeletonText>
        </span>
        <p className="coffee-card-meta">
          <SkeletonText>{sample(index).meta}</SkeletonText>
        </p>
        {byline ? (
          <p className="coffee-card-meta faint">
            <SkeletonText>by Sample Name</SkeletonText>
          </p>
        ) : null}
        <div className="coffee-card-foot">
          <span className="tag skeleton-block">12d off roast</span>
        </div>
      </div>
    </article>
  );
}

export function CoffeeRowSkeleton({ index }: { index: number }) {
  return (
    <article className="coffee-row">
      <div className="coffee-row-photo skeleton-photo" />
      <div className="coffee-row-name">
        <span className="coffee-row-title">
          <SkeletonText>{sample(index).coffee}</SkeletonText>
        </span>
        <p className="coffee-row-meta">
          <SkeletonText>{sample(index).meta}</SkeletonText>
        </p>
      </div>
      <div className="coffee-row-facts">
        <p className="coffee-row-state">
          <span className="coffee-row-mark" />
          <span className="coffee-row-lead">
            <SkeletonText>12 days off roast</SkeletonText>
          </span>
          <span className="coffee-row-note">
            <SkeletonText>In its window</SkeletonText>
          </span>
        </p>
      </div>
    </article>
  );
}

// A coffee to choose in the new-profile dialog. A button for its styles; Placeholder makes it inert.
export function CoffeeOptionSkeleton({ index }: { index: number }) {
  return (
    <button type="button">
      <span className="np-thumb skeleton-photo" />
      <span className="np-coffee-text">
        <span className="np-title">
          <SkeletonText>{sample(index).coffee}</SkeletonText>
        </span>
        <span className="np-desc">
          <SkeletonText>Local roaster</SkeletonText>
        </span>
        <span className="np-meta">
          <SkeletonText>light · washed · Ethiopia</SkeletonText>
        </span>
      </span>
    </button>
  );
}

// A row of the shot log, as Shots draws it: one table row on a wide screen, an entry on a narrow one.
export function LogbookRowSkeleton({ index }: { index: number }) {
  return (
    <tr className="clickable">
      <td data-label="Taste" className="logbook-taste">
        <span className="logbook-cup">
          <ShotGlass yieldG={0} width={26} />
        </span>
        <span className="logbook-taste-word">
          <SkeletonText>Balanced</SkeletonText>
        </span>
      </td>
      <td data-label="Pulled" className="logbook-pulled">
        <SkeletonText>7:42 AM</SkeletonText>
      </td>
      <td data-label="Coffee" className="logbook-coffee">
        <SkeletonText>{sample(index).coffee}</SkeletonText>
      </td>
      <td data-label="Grinder" className="logbook-grinder">
        <SkeletonText>{sample(index).grinder}</SkeletonText>
      </td>
      <td data-label="Grind" className="num">
        <SkeletonText>4.2</SkeletonText>
        <span className="logbook-microns" />
      </td>
      <td data-label="Dose → Yield" className="num">
        <SkeletonText>18.0 → 36.0</SkeletonText>
      </td>
      <td data-label="Ratio" className="num">
        <SkeletonText>1:2.0</SkeletonText>
      </td>
      <td data-label="Time" className="num">
        <SkeletonText>28s</SkeletonText>
      </td>
      <td data-label="Rating" className="logbook-rating">
        <SkeletonText>4.5</SkeletonText>
      </td>
      <td className="logbook-actions">
        <span className="btn btn-ghost btn-sm shot-row-slot">
          <RotateCcw />
        </span>
      </td>
    </tr>
  );
}

// A row of the home page's recent shots.
export function RecentShotRowSkeleton({ index }: { index: number }) {
  return (
    <tr>
      <td className="glass-cell">
        <ShotGlass yieldG={0} width={26} />
      </td>
      <td data-label="Pulled" className="logbook-pulled">
        <SkeletonText>7:42 AM</SkeletonText>
      </td>
      <td data-label="Coffee">
        <SkeletonText>{sample(index).coffee}</SkeletonText>
      </td>
      <td data-label="Grind" className="num dim">
        <SkeletonText>4.2</SkeletonText>
      </td>
      <td data-label="Dose → Yield" className="num">
        <SkeletonText>18 → 36</SkeletonText>
      </td>
      <td data-label="Time" className="num">
        <SkeletonText>28s</SkeletonText>
      </td>
      <td data-label="Rating">
        <span className="rating-score skeleton-text">
          <Star />4
        </span>
      </td>
    </tr>
  );
}

// The coach card as it reads with a suggestion, its most common state. The sample text is as long as
// typical advice, so it takes as many lines.
export function CoachSkeleton() {
  return (
    // aria-busy takes the loading card's held height on a narrow screen.
    <section className="coach" aria-busy="true">
      <span className="coach-cup">
        <ShotGlass yieldG={0} width={108} className="coach-glass" saucer />
      </span>
      <div>
        <h2 className="coach-headline">
          <SkeletonText>Grind 2 steps finer</SkeletonText>
        </h2>
        <p className="coach-reason">
          <SkeletonText>
            17s is 11s short of your usual 28s. Tighten the grind before touching anything else.
          </SkeletonText>
        </p>
        <div className="coach-readings-fit">
          <dl className="coach-readings">
            {['Dose', 'Yield', 'Grind', 'Time'].map((label) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  <SkeletonText>18.0</SkeletonText>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <div className="coach-actions">
        <span className="btn btn-primary skeleton-block">
          <Plus />
          Log the next shot
        </span>
        <span className="btn btn-ghost coach-coffee skeleton-block">
          <Coffee />
          <span className="coach-coffee-name">Ethiopia Guji Hambela</span>
        </span>
        <span className="confidence">
          <SkeletonText>Fairly sure</SkeletonText>
        </span>
      </div>
    </section>
  );
}

// The dial-in card of a coffee's page while its shots load: the next change, then the strip of cups.
// `advice` false leaves the change out, as a finished or frozen bag has none.
export function BagDialInSkeleton({ advice = true }: { advice?: boolean }) {
  return (
    <>
      {advice ? (
        <>
          <p className="next-pull">
            <SkeletonText>Grind 2 steps finer</SkeletonText>
          </p>
          <p className="dim small bag-reason">
            <SkeletonText>
              17s at 1:2 is running fast and it tasted sour. Both point the same way:
              under-extracted.
            </SkeletonText>
          </p>
        </>
      ) : null}
      <div className="bag-strip">
        <div className="dialin-strip">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="dialin-shot">
              <ShotGlass yieldG={0} width={44} />
              <span className="dialin-time">
                <SkeletonText>28s</SkeletonText>
              </span>
              <span className="dialin-delta" />
            </div>
          ))}
        </div>
        <div className="dialin-legend">
          <QualityLegend />
          <SkeletonText>Green time is on target (28 ± 3 s)</SkeletonText>
        </div>
      </div>
    </>
  );
}

// Beside the dial-in heading, which it moves a little on a phone.
export function ConfidenceSkeleton() {
  return (
    <span className="confidence skeleton-text">
      <CircleCheck />
      Confident
    </span>
  );
}

// What the coach said about a shot, on its own page.
export function ShotCoachSkeleton() {
  return (
    <div className="shot-coach-lines">
      <p>
        <SkeletonText>After this shot the coach said</SkeletonText>{' '}
        <strong>
          <SkeletonText>grind 2 steps finer.</SkeletonText>
        </strong>
      </p>
      <p className="shot-coach-reason">
        <SkeletonText>
          28s at 1:2 is inside the window. Pull it again and see if it repeats.
        </SkeletonText>
      </p>
      <ConfidenceSkeleton />
    </div>
  );
}

// The shots listed on a coffee's page.
export function BagShotsSkeleton() {
  return (
    <ol className="bag-shots">
      {Array.from({ length: 4 }, (_, i) => (
        <li key={i} className="bag-shot">
          <ShotGlass yieldG={0} width={34} />
          <div className="bag-shot-when">
            <SkeletonText>3 days ago</SkeletonText>
            <SkeletonText>day 12</SkeletonText>
          </div>
          <div className="bag-shot-figures">
            <SkeletonText>18 → 36 g</SkeletonText>
            <SkeletonText>1:2</SkeletonText>
            <SkeletonText>28 s</SkeletonText>
            <SkeletonText>grind 4.2</SkeletonText>
          </div>
          <div className="bag-shot-rating">
            <span className="rating-score skeleton-text">
              <Star />4
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function BagSummarySkeleton() {
  return (
    <p className="dash-summary bag-summary">
      <SkeletonText>12 shots</SkeletonText>
      <SkeletonText>4.2 average rating</SkeletonText>
      <SkeletonText>best at 28s, grind 4.2</SkeletonText>
    </p>
  );
}
