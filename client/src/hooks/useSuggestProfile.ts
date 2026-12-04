import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Es1Profile } from '@brewlab/shared';
import { api } from '../lib/api';

// Shared by the coffee page and profile picker. The draft opens unsaved, for review first.
export function useSuggestProfile() {
  const navigate = useNavigate();
  // The coffee being designed for, so a list can mark the one in flight.
  const [suggesting, setSuggesting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function suggest(coffeeId: string) {
    setSuggesting(coffeeId);
    setError(null);
    try {
      const res = await api<{ profile: Es1Profile; rationale: string; coffeeName: string }>(
        `/ai/suggest-profile/${coffeeId}`,
        { method: 'POST', body: {} },
      );
      navigate('/profiles/new', {
        state: { draft: res.profile, rationale: res.rationale, coffeeName: res.coffeeName },
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSuggesting(null);
    }
  }

  return { suggest, suggesting, error };
}
