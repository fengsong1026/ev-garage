import { ref } from 'vue';

export type TTheme = 'light' | 'dark';

const STORAGE_KEY = 'garage-theme';
const THEME_COLORS: Record<TTheme, string> = {
  dark: '#080d10',
  light: '#eef2f1',
};

/** Pure resolver so the precedence rules can be tested without a DOM. */
export function resolveInitialTheme(stored: string | null, prefersDark: boolean): TTheme {
  if (stored === 'light' || stored === 'dark') return stored;
  return prefersDark ? 'dark' : 'light';
}

function readStored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function systemPrefersDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

function apply(value: TTheme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = value;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLORS[value]);
}

export const theme = ref<TTheme>(resolveInitialTheme(readStored(), systemPrefersDark()));

export function setTheme(value: TTheme): void {
  theme.value = value;
  apply(value);
  try {
    localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // The theme still applies for this session.
  }
}

export function toggleTheme(): void {
  setTheme(theme.value === 'dark' ? 'light' : 'dark');
}

/** Apply the initial theme and follow the OS until the user makes a choice. */
export function initTheme(): void {
  apply(theme.value);
  try {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', (event: MediaQueryListEvent) => {
      if (readStored() !== null) return;
      theme.value = event.matches ? 'dark' : 'light';
      apply(theme.value);
    });
  } catch {
    // matchMedia is unavailable in some embedded contexts.
  }
}