import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { usePlaceholderShown } from '../../hooks/useDelayPassed';

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children ? <div className="small">{children}</div> : null}
    </div>
  );
}

// Draws nothing until the loading delay passes, so a quick load never flashes a placeholder.
export function Skeleton({
  label,
  lines = 4,
  className,
  secondary = false,
}: {
  label: string;
  lines?: number;
  className?: string;
  secondary?: boolean;
}) {
  // A `secondary` list waits on its own, so it never takes over the page's placeholder.
  const show = usePlaceholderShown({ handOver: !secondary });
  // The launch screen waits for the page, not for a part of it.
  const pageLoading = secondary ? undefined : '';
  // The status region exists from the start: screen readers skip one that arrives already filled.
  if (!show) return <div role="status" data-page-loading={pageLoading} />;
  return (
    <div
      className={className ? `skeleton ${className}` : 'skeleton'}
      role="status"
      data-page-loading={pageLoading}
    >
      <p className="sr-only">{label}</p>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="skeleton-line" aria-hidden="true" />
      ))}
    </div>
  );
}

export function Banner({
  kind = 'info',
  icon: Icon,
  children,
}: {
  kind?: 'info' | 'good' | 'bad' | 'warn';
  icon?: LucideIcon;
  children: ReactNode;
}) {
  if (!Icon) return <div className={`banner ${kind}`}>{children}</div>;
  return (
    <div className={`banner ${kind} with-icon`}>
      <Icon className="banner-icon" size={18} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function Stat({
  label,
  value,
  unit,
  note,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  note?: ReactNode;
}) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">
        {value}
        {unit ? <span className="unit">{unit}</span> : null}
      </div>
      {note ? <div className="stat-note">{note}</div> : null}
    </div>
  );
}

// For waits of tens of seconds; `seconds` is real elapsed time, shown once it's worth reassuring about.
export function Working({ label, seconds }: { label: string; seconds?: number | null }) {
  return (
    <span className="working">
      <span className="working-bars" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
      {label}
      {seconds != null && seconds >= 4 ? <span className="working-clock">{seconds}s</span> : null}
    </span>
  );
}
