import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { ClipboardCopy, Download, RefreshCcw, X } from 'lucide-react';

interface AppLog { path: string; contents: string }

export function ApplicationLogDialog({ onClose }: { onClose: () => void }) {
  const [log, setLog] = useState<AppLog | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notification, setNotification] = useState<string | null>(null);

  const refresh = async () => {
    if (!isTauri()) return;
    setBusy(true);
    setError(null);
    try { setLog(await invoke<AppLog>('read_application_log')); }
    catch (cause) { setError(String(cause)); }
    finally { setBusy(false); }
  };
  useEffect(() => { void refresh(); }, []);
  const copy = async () => {
    if (!log) return;
    try {
      await navigator.clipboard.writeText(log.contents);
      setNotification('Copied to clipboard.');
    } catch (cause) { setError(String(cause)); }
  };
  const exportLog = async () => {
    try {
      const destination = await save({
        title: 'Export ProtoCad application log',
        defaultPath: 'protocad-app.log',
        filters: [{ name: 'Application log', extensions: ['log', 'txt'] }],
      });
      if (typeof destination !== 'string') return;
      await invoke('export_application_log', { destination });
      setNotification('Application log exported.');
    } catch (cause) { setError(String(cause)); }
  };

  return <div className="application-log-overlay" onMouseDown={e => {
    if (e.target === e.currentTarget) onClose();
  }}>
    <section className="application-log-dialog" role="dialog" aria-modal="true"
      aria-label="ProtoCad application log">
      <header>
        <div><strong>Application log</strong>
          <small>Warnings, errors and diagnostics from ProtoCad</small></div>
        <button onClick={onClose} title="Close" aria-label="Close"><X size={17}/></button>
      </header>
      <div className="application-log-content">
        <small>{log?.path ?? 'Loading…'}</small>
        <textarea aria-label="Application log contents" readOnly spellCheck={false}
          value={log?.contents ?? ''} />
      </div>
      {error && <p className="application-log-error" role="alert">{error}</p>}
      {notification && <p className="application-log-feedback" role="status">{notification}</p>}
      <footer>
        <button disabled={busy} onClick={() => void refresh()}>
          <RefreshCcw size={14}/> Refresh
        </button>
        <button disabled={!log} onClick={() => void copy()}>
          <ClipboardCopy size={14}/> Copy
        </button>
        <button onClick={() => void exportLog()}>
          <Download size={14}/> Export complete log
        </button>
      </footer>
    </section>
  </div>;
}
