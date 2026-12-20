import { useState } from 'react';

const KEY = 'brewlab.coffeesView';

export type CoffeesView = 'cards' | 'list';

// As last left on this device; cards by default.
export function coffeesViewAtStart(): CoffeesView {
  try {
    if (localStorage.getItem(KEY) === 'list') return 'list';
  } catch {
    // Private mode: nothing is remembered.
  }
  return 'cards';
}

export function useCoffeesView() {
  const [view, setView] = useState(coffeesViewAtStart);

  function choose(next: CoffeesView) {
    setView(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Private mode: the choice lasts until the page is left.
    }
  }

  return [view, choose] as const;
}
