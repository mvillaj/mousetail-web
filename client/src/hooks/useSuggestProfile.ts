import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FLAVOR_GOALS,
  type Es1Profile,
  type FlavorGoal,
  type SuggestedProfile,
} from '@brewlab/shared';
import { api } from '../lib/api';

// What the editor receives in router state. `draft` is the profile, unsaved until the person saves it.
export interface SuggestionState extends Omit<SuggestedProfile, 'profile'> {
  draft: Es1Profile;
  coffeeId: string;
}

// Router state outlives a deploy, so a suggestion opened before one may lack fields added since.
export function isSuggestionState(state: unknown): state is SuggestionState {
  return (
    typeof state === 'object' &&
    state !== null &&
    'draft' in state &&
    typeof state.draft === 'object' &&
    state.draft !== null &&
    'coffeeId' in state &&
    typeof state.coffeeId === 'string' &&
    'rationale' in state &&
    typeof state.rationale === 'string' &&
    'coffeeName' in state &&
    typeof state.coffeeName === 'string' &&
    'flavorGoal' in state &&
    (FLAVOR_GOALS as readonly unknown[]).includes(state.flavorGoal) &&
    'changes' in state &&
    Array.isArray(state.changes)
  );
}

// The editor asks again for another goal in place, so this is shared outside the hook.
export async function requestSuggestion(
  coffeeId: string,
  goal: FlavorGoal | undefined,
  signal: AbortSignal,
): Promise<SuggestionState> {
  const { profile, ...rest } = await api<SuggestedProfile>(`/ai/suggest-profile/${coffeeId}`, {
    method: 'POST',
    body: goal ? { goal } : {},
    signal,
  });
  return { ...rest, draft: profile, coffeeId };
}

// Shared by the coffee page and profile picker. The draft opens unsaved, for review first.
export function useSuggestProfile() {
  const navigate = useNavigate();
  // The coffee being designed for, so a list can mark the one in flight.
  const [suggesting, setSuggesting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A page left mid-request drops the answer, so it can't navigate from wherever the person went.
  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => () => inFlight.current?.abort(), []);

  async function suggest(coffeeId: string) {
    const controller = new AbortController();
    inFlight.current = controller;
    setSuggesting(coffeeId);
    setError(null);
    try {
      const state = await requestSuggestion(coffeeId, undefined, controller.signal);
      if (controller.signal.aborted) return;
      navigate('/profiles/new', { state });
    } catch (err) {
      if (!controller.signal.aborted) setError((err as Error).message);
    } finally {
      setSuggesting(null);
    }
  }

  return { suggest, suggesting, error };
}
