import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { isValidAccentColor } from '../../constants/personalization';
import type { AccentColorId, ThemePreference } from '../../types/domain';

interface ThemeContextValue {
  preference: ThemePreference;
  accent: AccentColorId;
  resolvedTheme: 'light' | 'dark';
  setPreference: (next: ThemePreference, uid?: string) => void;
  setAccent: (next: AccentColorId, uid?: string) => void;
  applyAccountTheme: (uid: string, nextPref?: ThemePreference | null, nextAccent?: AccentColorId | null) => void;
  toggleLightDark: () => void;
}

const THEME_KEY = 'riven.theme';
const ACCENT_KEY = 'riven.accent';
const ThemeContext = createContext<ThemeContextValue | null>(null);

function resolveTheme(pref: ThemePreference): 'light' | 'dark' {
  if (pref === 'dark') return 'dark';
  if (pref === 'light') return 'light';
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

function readStoredTheme(uid?: string): ThemePreference {
  try {
    const raw = (uid ? localStorage.getItem(`${THEME_KEY}.${uid}`) : null) || localStorage.getItem(THEME_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    // Storage unavailable
  }
  return 'system';
}

function readStoredAccent(uid?: string): AccentColorId {
  try {
    const raw = (uid ? localStorage.getItem(`${ACCENT_KEY}.${uid}`) : null) || localStorage.getItem(ACCENT_KEY);
    if (isValidAccentColor(raw)) return raw;
  } catch {
    // Storage unavailable
  }
  return 'spruce';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(() => readStoredTheme());
  const [accent, setAccentState] = useState<AccentColorId>(() => readStoredAccent());
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => resolveTheme(preference));

  const applyDomTheme = useCallback((pref: ThemePreference, nextAccent: AccentColorId) => {
    const resolved = resolveTheme(pref);
    setResolvedTheme(resolved);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', resolved === 'dark');
      document.documentElement.setAttribute('data-accent', nextAccent);
    }
  }, []);

  useEffect(() => {
    applyDomTheme(preference, accent);
    if (preference !== 'system' || typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => applyDomTheme('system', accent);
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, [preference, accent, applyDomTheme]);

  const setPreference = useCallback((next: ThemePreference, uid?: string) => {
    setPreferenceState(next);
    try {
      localStorage.setItem(THEME_KEY, next);
      if (uid) localStorage.setItem(`${THEME_KEY}.${uid}`, next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const setAccent = useCallback((next: AccentColorId, uid?: string) => {
    const safeAccent: AccentColorId = isValidAccentColor(next) ? next : 'spruce';
    setAccentState(safeAccent);
    try {
      localStorage.setItem(ACCENT_KEY, safeAccent);
      if (uid) localStorage.setItem(`${ACCENT_KEY}.${uid}`, safeAccent);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const applyAccountTheme = useCallback(
    (uid: string, nextPref?: ThemePreference | null, nextAccent?: AccentColorId | null) => {
      const resolvedPref: ThemePreference =
        nextPref === 'light' || nextPref === 'dark' || nextPref === 'system'
          ? nextPref
          : readStoredTheme(uid);
      const resolvedAccent: AccentColorId = isValidAccentColor(nextAccent)
        ? nextAccent
        : readStoredAccent(uid);

      setPreferenceState(resolvedPref);
      setAccentState(resolvedAccent);
      try {
        localStorage.setItem(THEME_KEY, resolvedPref);
        localStorage.setItem(ACCENT_KEY, resolvedAccent);
        if (uid) {
          localStorage.setItem(`${THEME_KEY}.${uid}`, resolvedPref);
          localStorage.setItem(`${ACCENT_KEY}.${uid}`, resolvedAccent);
        }
      } catch {
        // Ignore storage errors
      }
    },
    []
  );

  const toggleLightDark = useCallback(() => {
    setPreference(resolvedTheme === 'dark' ? 'light' : 'dark');
  }, [resolvedTheme, setPreference]);

  return (
    <ThemeContext.Provider
      value={{
        preference,
        accent,
        resolvedTheme,
        setPreference,
        setAccent,
        applyAccountTheme,
        toggleLightDark,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
