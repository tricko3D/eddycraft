import { invoke, isTauri } from '@tauri-apps/api/core';

let installed = false;
const recent = new Map<string, number>();

function explain(value: unknown): string {
  if (value instanceof Error) return value.stack || value.message;
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value); }
  catch { return String(value); }
}

/** One native destination for important frontend and native diagnostics.
 * Keep the browser's console output intact for local development. */
export function reportAppEvent(
  level: 'INFO' | 'WARN' | 'ERROR', source: string, message: unknown,
): void {
  if (!isTauri()) return;
  const details = explain(message);
  // React can repeat the same error dozens of times during a render failure.
  const key = `${level}:${source}:${details}`;
  const now = Date.now();
  if ((recent.get(key) ?? 0) + 3000 > now) return;
  recent.set(key, now);
  if (recent.size > 200) recent.clear();
  void invoke('log_client_event', {
    level, source, message: details,
  }).catch(() => {
    // Never recurse through console.error if the log command itself fails.
  });
}

export function installAppErrorReporting(): void {
  if (installed || !isTauri()) return;
  installed = true;
  const originalError = console.error.bind(console);
  const originalWarn = console.warn.bind(console);
  console.error = (...args: unknown[]) => {
    originalError(...args);
    reportAppEvent('ERROR', 'console', args.map(explain).join(' '));
  };
  console.warn = (...args: unknown[]) => {
    originalWarn(...args);
    reportAppEvent('WARN', 'console', args.map(explain).join(' '));
  };
  window.addEventListener('error', event => {
    reportAppEvent('ERROR', 'window', event.error ?? event.message);
  });
  window.addEventListener('unhandledrejection', event => {
    reportAppEvent('ERROR', 'unhandled-promise', event.reason);
  });
}
