/** A webview exposes both a physical mouse and a trackpad as pointerType
 * "mouse"; this is a user preference, NOT automatic device detection. */
export type NavigationInput = 'mouse' | 'trackpad';
export const NAVIGATION_INPUT_KEY = 'protocad.navigation-input';

export function defaultNavigationInput(platform: string): NavigationInput {
  // Favor the usual built-in input on Macs, the historical mouse controls
  // on Windows and Linux. External mice can override the preference.
  return /mac/i.test(platform) ? 'trackpad' : 'mouse';
}

export function validNavigationInput(value: unknown): value is NavigationInput {
  return value === 'mouse' || value === 'trackpad';
}

export function loadNavigationInput(
  platform: string,
  getItem: (key: string) => string | null,
): NavigationInput {
  try {
    const stored = getItem(NAVIGATION_INPUT_KEY);
    if (validNavigationInput(stored)) return stored;
  } catch {
    // A disabled storage backend should not prevent the editor from starting.
  }
  return defaultNavigationInput(platform);
}

export function storeNavigationInput(
  value: NavigationInput, setItem: (key: string, value: string) => void,
): void {
  try { setItem(NAVIGATION_INPUT_KEY, value); }
  catch { /* Webview storage can be unavailable under restrictive policies */ }
}
