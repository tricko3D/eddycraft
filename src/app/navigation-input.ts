/** Tauri's native backend enumerates connected HID/PnP devices.
 * OS inventories can tell which devices are present, but not reliably which
 * device emitted each browser-synthesized "mouse" click. When both are present,
 * keep the original mouse mapping unless the user explicitly chooses Trackpad. */
export type NavigationInput = 'mouse' | 'trackpad';
export type NavigationPreference = 'auto' | NavigationInput;

export interface PointingDevices {
  hasMouse: boolean;
  hasTrackpad: boolean;
  available: boolean;
}
export const NAVIGATION_INPUT_KEY = 'protocad.navigation-input';

export function defaultNavigationInput(platform: string): NavigationInput {
  return /mac/i.test(platform) ? 'trackpad' : 'mouse';
}

export function validNavigationPreference(value: unknown): value is NavigationPreference {
  return value === 'auto' || value === 'mouse' || value === 'trackpad';
}

export function loadNavigationPreference(
  getItem: (key: string) => string | null,
): NavigationPreference {
  try {
    const stored = getItem(NAVIGATION_INPUT_KEY);
    if (validNavigationPreference(stored)) return stored;
  } catch {
    // Webview storage can be disabled. Auto remains a safe fallback.
  }
  return 'auto';
}

export function storeNavigationPreference(
  value: NavigationPreference,
  setItem: (key: string, value: string) => void,
): void {
  try { setItem(NAVIGATION_INPUT_KEY, value); }
  catch { /* Webview storage can be restricted. */ }
}

/** Automatic mode prefers the historical mouse controls when an identifiable
 * separate mouse and a trackpad are BOTH connected. This is a limitation of
 * device-presence detection, and Settings allows an explicit override. */
export function resolveNavigationInput(
  preference: NavigationPreference,
  devices: PointingDevices | null,
  platform: string,
): NavigationInput {
  if (preference !== 'auto') return preference;
  if (devices?.available) {
    if (devices.hasMouse) return 'mouse';
    if (devices.hasTrackpad) return 'trackpad';
  }
  return defaultNavigationInput(platform);
}
