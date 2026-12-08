import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STOCK_PROFILES } from '@brewlab/shared';
import { isSuggestionState, useSuggestProfile } from '../useSuggestProfile';

function CoffeePage() {
  const { suggest, suggesting } = useSuggestProfile();
  return (
    <>
      <button onClick={() => void suggest('cof_1')}>Suggest</button>
      {suggesting ? <p>Designing</p> : null}
      <Link to="/elsewhere">Elsewhere</Link>
    </>
  );
}

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/coffees/cof_1']}>
      <Routes>
        <Route path="/coffees/:id" element={<CoffeePage />} />
        <Route path="/profiles/new" element={<p>The editor</p>} />
        <Route path="/elsewhere" element={<p>Somewhere else</p>} />
      </Routes>
    </MemoryRouter>,
  );

// The suggestion answers only when the test says so.
function stubPendingSuggestion() {
  let answer: (r: Response) => void = () => {};
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<Response>((r) => (answer = r))),
  );
  const lever = STOCK_PROFILES.find((p) => p.name === 'Lever');
  return () =>
    act(async () =>
      answer(
        new Response(
          JSON.stringify({
            profile: lever,
            rationale: 'Why.',
            coffeeName: 'Hi-Fi Espresso',
            flavorGoal: 'body',
            changes: [],
          }),
          { status: 200 },
        ),
      ),
    );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useSuggestProfile', () => {
  it('opens the draft in the editor when the suggestion arrives', async () => {
    const arrive = stubPendingSuggestion();
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Suggest' }));
    await arrive();
    expect(await screen.findByText('The editor')).toBeInTheDocument();
  });

  it('stays where the person went if they left before the suggestion arrived', async () => {
    const arrive = stubPendingSuggestion();
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Suggest' }));
    await userEvent.click(screen.getByRole('link', { name: 'Elsewhere' }));
    await arrive();
    expect(screen.getByText('Somewhere else')).toBeInTheDocument();
    expect(screen.queryByText('The editor')).not.toBeInTheDocument();
  });
});

describe('isSuggestionState', () => {
  const lever = STOCK_PROFILES.find((p) => p.name === 'Lever');
  const current = {
    draft: lever,
    rationale: 'Why.',
    coffeeName: 'Hi-Fi Espresso',
    coffeeId: 'cof_1',
    flavorGoal: 'body',
    changes: [],
  };

  it('accepts a suggestion as the editor receives it', () => {
    expect(isSuggestionState(current)).toBe(true);
  });

  it('turns away state from before goals and changes existed, and anything else', () => {
    expect(isSuggestionState({ draft: lever, rationale: 'Why.', coffeeName: 'Hi-Fi' })).toBe(false);
    expect(isSuggestionState({ ...current, flavorGoal: 'bitter' })).toBe(false);
    expect(isSuggestionState({ justSaved: true })).toBe(false);
    expect(isSuggestionState(null)).toBe(false);
  });
});
