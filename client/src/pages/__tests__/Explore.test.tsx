import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STOCK_PROFILES, type BrewProfileRecord, type Coffee } from '@brewlab/shared';
import Explore from '../Explore';

vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ user: { id: 'usr_me', displayName: 'Ada Lovelace' } }),
}));
vi.mock('../../lib/machines', () => ({
  useMachines: () => ({ capabilities: { profiling: 'pressure', cloud: null } }),
}));

const coffee = (id: string, name: string, ownerId: string, ownerName: string): Coffee => ({
  id,
  ownerId,
  ownerName,
  name,
  roaster: 'Roastery',
  origin: null,
  region: null,
  producer: null,
  varietal: null,
  process: null,
  roastLevel: null,
  altitudeMasl: null,
  roastDate: null,
  tastingNotes: [],
  url: null,
  notes: null,
  isPublic: true,
  clonedFromId: null,
  createdAt: '2026-11-01T10:00:00.000Z',
  pinnedAt: null,
  finishedAt: null,
  bagOpenedAt: null,
  photoUrl: null,
});

const stock = STOCK_PROFILES[0];
const profile = (id: string, name: string, userId: string, ownerName: string) =>
  ({
    id,
    userId,
    ownerName,
    name,
    description: null,
    isPublic: true,
    profile: { ...stock, id, name },
    syncState: 'local',
    fellowProfileId: null,
    lastPushedAt: null,
    origin: 'local',
    sourceDeviceId: null,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
  }) satisfies BrewProfileRecord;

beforeEach(() => {
  const coffees = [
    coffee('cof_mine', 'My Kenya', 'usr_me', 'Ada Lovelace'),
    coffee('cof_theirs', 'Their Ethiopia', 'usr_them', 'Grace Hopper'),
  ];
  const profiles = [
    profile('prf_mine', 'My Lever', 'usr_me', 'Ada Lovelace'),
    profile('prf_theirs', 'Their Bloom', 'usr_them', 'Grace Hopper'),
  ];
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (url: string) =>
        new Response(JSON.stringify(url.startsWith('/api/profiles') ? profiles : coffees), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    ),
  );
});

afterEach(() => vi.unstubAllGlobals());

function card(name: string): HTMLElement {
  const found = screen.getByRole('link', { name }).closest<HTMLElement>('article, .card');
  if (!found) throw new Error(`No card for ${name}`);
  return found;
}

function renderExplore() {
  render(
    <MemoryRouter>
      <Explore />
    </MemoryRouter>,
  );
}

it("offers Clone on other people's coffees but not on your own", async () => {
  renderExplore();
  await screen.findByRole('link', { name: 'Their Ethiopia' });
  expect(within(card('Their Ethiopia')).getByRole('button', { name: 'Clone' })).toBeVisible();
  expect(within(card('My Kenya')).queryByRole('button', { name: 'Clone' })).toBeNull();
});

it("offers Clone on other people's profiles but not on your own", async () => {
  renderExplore();
  await userEvent.click(await screen.findByRole('button', { name: 'Profiles' }));
  await screen.findByRole('link', { name: 'Their Bloom' });
  expect(within(card('Their Bloom')).getByRole('button', { name: 'Clone' })).toBeVisible();
  expect(within(card('My Lever')).queryByRole('button', { name: 'Clone' })).toBeNull();
});

it('asks the server to leave out your own coffees once you turn on Hide mine', async () => {
  renderExplore();
  await screen.findByRole('link', { name: 'Their Ethiopia' });
  const toggle = screen.getByRole('button', { name: 'Hide mine' });
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(vi.mocked(fetch)).toHaveBeenLastCalledWith(
    expect.stringMatching(/^\/api\/coffees\/public\?.*hideMine=1/),
    expect.anything(),
  );
});

it('blinks the Hide mine eye when toggled, not when coming back from Profiles', async () => {
  renderExplore();
  const blinking = () =>
    screen.getByRole('button', { name: 'Hide mine' }).querySelector('.eye-blink') != null;
  await userEvent.click(await screen.findByRole('button', { name: 'Hide mine' }));
  expect(blinking()).toBe(true);

  await userEvent.click(screen.getByRole('button', { name: 'Profiles' }));
  await userEvent.click(screen.getByRole('button', { name: 'Coffees' }));
  expect(screen.getByRole('button', { name: 'Hide mine' })).toHaveAttribute('aria-pressed', 'true');
  expect(blinking()).toBe(false);
});

it('does not call Explore empty while a new filter loads, after an empty one', async () => {
  let answer: ((r: Response) => void) | null = null;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url.includes('hideMine=1')
        ? new Promise<Response>((r) => (answer = r))
        : Promise.resolve(new Response('[]', { status: 200 })),
    ),
  );
  renderExplore();
  expect(await screen.findByText('Nothing published yet')).toBeTruthy();

  await userEvent.click(screen.getByRole('button', { name: 'Hide mine' }));
  expect(screen.queryByText('Nothing published yet')).toBeNull();
  expect(answer).not.toBeNull();
});

it('says why when published coffees could not be loaded', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () => new Response(JSON.stringify({ error: 'The server fell over' }), { status: 500 }),
    ),
  );
  renderExplore();
  expect(
    await screen.findByText(/Couldn't load published coffees: The server fell over/),
  ).toBeTruthy();
  expect(screen.queryByText('Nothing published yet')).toBeNull();
});
