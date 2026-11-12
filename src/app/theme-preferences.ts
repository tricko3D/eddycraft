export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export const THEME_PREFERENCE_KEY = 'protobo.theme.v1';

export function parseThemePreference(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

export function loadThemePreference(
  getItem: (key: string) => string | null = key => localStorage.getItem(key),
): ThemePreference {
  try { return parseThemePreference(getItem(THEME_PREFERENCE_KEY)); }
  catch { return 'system'; }
}

export function saveThemePreference(
  preference: ThemePreference,
  setItem: (key: string, value: string) => void = (key, value) => localStorage.setItem(key, value),
): void {
  try { setItem(THEME_PREFERENCE_KEY, preference); }
  catch { /* Persisting preferences may be unavailable in a restricted WebView. */ }
}

export function resolveTheme(preference: ThemePreference, systemDark: boolean): ResolvedTheme {
  return preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;
}

export function applyThemePreference(preference: ThemePreference, systemDark: boolean): void {
  const resolved=resolveTheme(preference,systemDark);
  document.documentElement.dataset.theme = resolved;
  document.querySelector('meta[name="theme-color"]')
    ?.setAttribute('content',resolved==='dark'?'#34322f':'#f7f8fa');
}

export function currentSystemThemeIsDark(): boolean {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function initializeTheme(): void {
  applyThemePreference(loadThemePreference(), currentSystemThemeIsDark());
}
