import type { Shot } from '@brewlab/shared';

// `near` is "Today" or "Yesterday", else null. `short` is the compact date for a small heading.
export type Day = { key: string; date: string; short: string; near: string | null; shots: Shot[] };

const localDayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

function dayNames(d: Date, now: Date): Pick<Day, 'date' | 'short' | 'near'> {
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const sameYear = d.getFullYear() === now.getFullYear();
  const date = d.toLocaleDateString([], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: sameYear ? undefined : 'numeric',
  });
  const short = d.toLocaleDateString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
  });
  const near =
    localDayKey(d) === localDayKey(now)
      ? 'Today'
      : localDayKey(d) === localDayKey(yesterday)
        ? 'Yesterday'
        : null;
  return { date, short, near };
}

// The server sends newest first, so a day's shots are always next to each other.
export function byLocalDay(shots: Shot[], now: Date): Day[] {
  const days: Day[] = [];
  for (const s of shots) {
    const brewed = new Date(s.brewedAt);
    const key = localDayKey(brewed);
    const last = days.at(-1);
    if (last?.key === key) last.shots.push(s);
    else days.push({ key, ...dayNames(brewed, now), shots: [s] });
  }
  return days;
}

export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
