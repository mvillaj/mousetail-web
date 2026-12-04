import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type ThemePref = 'light' | 'dark' | 'auto';

const KEY = 'brewlab.theme';
const FINISH_KEY = 'brewlab.finish';

// A finish sets the action colour and tints the ground, separate from light/dark. Names describe colourways; Mousetail is not affiliated with Fellow.
export const FINISHES = [
  { value: 'crema', label: 'Crema orange', body: '#d9622b', wood: '#f4efe9', house: true },
  { value: 'sesame-walnut', label: 'Sesame + Walnut', body: '#e9dcc4', wood: '#6b4428' },
  { value: 'cherry-walnut', label: 'Cherry Red + Walnut', body: '#c4302b', wood: '#6b4428' },
  { value: 'marine-walnut', label: 'Marine Blue + Walnut', body: '#2c5a9a', wood: '#6b4428' },
  { value: 'woodland-walnut', label: 'Woodland + Walnut', body: '#3d6a4b', wood: '#6b4428' },
  { value: 'chocolate-maple', label: 'Malted Chocolate + Maple', body: '#6a4635', wood: '#d9b98c' },
  { value: 'black', label: 'Black', body: '#1f1c1b', wood: '#3a3634' },
] as const;

export const DEFAULT_FINISH = 'crema';

export type Finish = (typeof FINISHES)[number]['value'];

export function storedFinish(): Finish {
  const raw = localStorage.getItem(FINISH_KEY);
  return FINISHES.some((f) => f.value === raw) ? (raw as Finish) : DEFAULT_FINISH;
}

export function applyFinish(finish: Finish) {
  document.documentElement.dataset.finish = finish;
  syncThemeColor();
}

// Read back from CSS so the palette isn't duplicated.
export function syncThemeColor() {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta || !document.body) return;
  const bg = getComputedStyle(document.body).backgroundColor;
  if (!bg || bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)') return;
  meta.content = bg;
}

export function systemTheme(): 'light' | 'dark' {
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

// Unset means light, not the OS: everyone opens the same until they choose.
export function storedPref(): ThemePref {
  const raw = localStorage.getItem(KEY);
  return raw === 'light' || raw === 'dark' || raw === 'auto' ? raw : 'light';
}

// The attribute is always concrete, so the stylesheet needs one palette per theme.
export function applyTheme(pref: ThemePref) {
  document.documentElement.dataset.theme = pref === 'auto' ? systemTheme() : pref;
  syncThemeColor();
}

interface ThemeState {
  pref: ThemePref;
  resolved: 'light' | 'dark';
  setPref: (p: ThemePref) => void;
  finish: Finish;
  setFinish: (f: Finish) => void;
}

const Ctx = createContext<ThemeState | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<ThemePref>(() => storedPref());
  const [resolved, setResolved] = useState<'light' | 'dark'>(() =>
    pref === 'auto' ? systemTheme() : pref,
  );

  const [finish, setFinishState] = useState<Finish>(() => storedFinish());

  const setFinish = (f: Finish) => {
    localStorage.setItem(FINISH_KEY, f);
    setFinishState(f);
    applyFinish(f);
  };

  const setPref = (p: ThemePref) => {
    localStorage.setItem(KEY, p);
    setPrefState(p);
    setResolved(p === 'auto' ? systemTheme() : p);
    applyTheme(p);
  };

  // On "auto", track the OS live rather than only at load.
  useEffect(() => {
    applyTheme(pref);
    if (pref !== 'auto') return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => {
      setResolved(systemTheme());
      applyTheme('auto');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [pref]);

  const value: ThemeState = { pref, resolved, setPref, finish, setFinish };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
