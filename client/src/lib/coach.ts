import type { Suggestion } from '@brewlab/shared';

// Rewrites how the suggestion is phrased, never what it says.
// Leave the ratio out only where the target is shown beside the line. A hold names the grind only
// when the shot recorded one.
export function baristaLine(
  s: Suggestion,
  { grindKnown, withRatio = true }: { grindKnown: boolean; withRatio?: boolean },
): string {
  const steps = `${s.steps} step${s.steps === 1 ? '' : 's'}`;
  // The ratio targets live in the shared headline ("try 1:2.4"); keep them.
  const ratio = withRatio ? s.headline.match(/1:\d+(\.\d+)?/)?.[0] : undefined;
  switch (s.direction) {
    case 'finer':
      return `Grind ${steps} finer`;
    case 'coarser':
      return `Grind ${steps} coarser`;
    case 'more-yield':
      return ratio ? `Let it run to ${ratio}` : 'Let it run a little longer';
    case 'less-yield':
      return ratio ? `Stop it at ${ratio}` : 'Stop it a little sooner';
    case 'hold':
      if (s.confidence === 'low') return 'Keep it, and taste the next one';
      return grindKnown ? 'Keep this grind' : 'Keep this recipe';
  }
}

export const CONFIDENCE_LABEL: Record<Suggestion['confidence'], string> = {
  high: 'Confident',
  medium: 'Fairly sure',
  // Also shown on tasted shots, where the guess is about the target, so it MUST NOT ask for a taste.
  low: 'A best guess',
};
