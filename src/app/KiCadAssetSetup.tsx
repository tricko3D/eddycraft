import { useCallback, useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ask, open } from '@tauri-apps/plugin-dialog';
import { AlertCircle, Check, Clock3, FolderOpen, LoaderCircle, RefreshCcw, X } from 'lucide-react';

export interface AssetInspection {
  installed: boolean;
  message: string | null;
  cliPath: string;
  version: string;
  roots: string[];
  symbolLibraries: number;
  footprintFiles: number;
  modelFiles: number;
  conversionJobs: number;
  modelBytes: number;
  cacheDirectory: string;
  completedModels: number;
  ready: boolean;
  warnings: string[];
}
export interface AssetProgress {
  phase: string;
  done: number;
  total: number;
  cached: number;
  converted: number;
  failed: number;
  source: string;
  elapsedSeconds: number;
  etaSeconds: number | null;
  errors: string[];
}
interface ErrorLog { path: string; contents: string }

function timeHuman(s: number | null): string {
  if (s === null) return 'Calculating…';
  if (s < 60) return s < 1 ? 'Finishing…' : s + 's';
  if (s < 3600) return Math.floor(s / 60) + 'm ' + String(s % 60).padStart(2, '0') + 's';
  return Math.floor(s / 3600) + 'h ' + String(Math.floor(s / 60) % 60).padStart(2, '0') + 'm';
}

/** Optional bulk model preparation, opened only from Settings.
 * The editor and KiCad schematic import never wait for this screen. */
export function KiCadAssetSetup({ onClose, onCacheCleared }: {
  onClose: () => void; onCacheCleared?: () => void;
}) {
  const [phase, setPhase] = useState<'checking' | 'missing' | 'ready' | 'running' | 'cancelling' | 'cancelled' | 'complete' | 'error'>('checking');
  const [details, setDetails] = useState<AssetInspection | null>(null);
  const [progress, setProgress] = useState<AssetProgress | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [cliOverride, setCliOverride] = useState<string | undefined>();
  const [errorLog, setErrorLog] = useState<ErrorLog | null>(null);
  const [readingLog, setReadingLog] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [info, setInfo] = useState<string | null>(null);

  const inspect = useCallback(async (override?: string) => {
    setPhase('checking');
    setFailure(null);
    try {
      if (!isTauri()) {
        setPhase('missing');
        setFailure('3D model preparation is available in the desktop app.');
        return;
      }
      const running = await invoke<AssetProgress | null>('get_kicad_asset_progress');
      if (running && ['indexing', 'hashing', 'converting', 'cancelling'].includes(running.phase)) {
        setProgress(running);
        setPhase(running.phase === 'cancelling' ? 'cancelling' : 'running');
        return;
      }
      if (running?.phase === 'cancelled') {
        setProgress(running);
        setPhase('cancelled');
        return;
      }
      const status = await invoke<AssetInspection>('inspect_kicad_assets', { cliOverride: override });
      setDetails(status);
      setPhase(!status.installed ? 'missing' : status.ready ? 'complete' : 'ready');
    } catch (error) {
      setFailure(String(error));
      setPhase('error');
    }
  }, []);

  useEffect(() => { void inspect(); }, [inspect]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<AssetProgress>('kicad-assets-progress', event => {
      if (!disposed) setProgress(event.payload);
    }).then(fn => { if (disposed) fn(); else unlisten = fn; })
      .catch(error => { if (!disposed) setFailure(String(error)); });
    return () => { disposed = true; unlisten?.(); };
  }, []);

  useEffect(() => {
    if (progress?.phase === 'complete') {
      void inspect();
    } else if (progress?.phase === 'cancelled') {
      setPhase('cancelled');
      setFailure(null);
    } else if (progress?.phase === 'incomplete') {
      setFailure('Some models could not be prepared. View the error log for details.');
      setPhase('error');
    }
  }, [progress?.phase, inspect]);

  const chooseKiCad = async () => {
    try {
      const choice = await open({ title: 'Find KiCad', multiple: false, directory: false,
        filters: [{ name: 'KiCad application', extensions: ['exe'] }] });
      if (typeof choice === 'string') {
        setCliOverride(choice);
        await inspect(choice);
      }
    } catch (error) { setFailure(String(error)); }
  };
  const prepareAll = async () => {
    setPhase('running');
    setInfo(null);
    setProgress(null);
    setFailure(null);
    setErrorLog(null);
    try {
      const status = await invoke<AssetInspection>('prepare_kicad_assets', { cliOverride });
      setDetails(status);
      if (!status.ready) throw new Error('Some models could not be prepared. See the error log.');
      setPhase('complete');
    } catch (error) {
      const reason = String(error);
      if (reason.toLowerCase().includes('cancelled')) {
        setFailure(null);
        setPhase('cancelled');
      } else {
        setFailure(reason);
        setPhase('error');
      }
    }
  };
  const cancelPreparation = async () => {
    setPhase('cancelling');
    try {
      const accepted = await invoke<boolean>('cancel_kicad_asset_preparation');
      if (!accepted) void inspect(cliOverride);
    } catch (error) {
      setFailure(String(error));
      setPhase('error');
    }
  };
  const clearCache = async () => {
    try {
      const confirmed = await ask(
        'Delete all prepared 3D models? They will be prepared again when needed.',
        { title: 'Clear 3D models', kind: 'warning' },
      );
      if (!confirmed) return;
      setClearingCache(true);
      setFailure(null);
      await invoke<void>('clear_kicad_asset_cache');
      setProgress(null);
      setDetails(null);
      setErrorLog(null);
      setInfo('Prepared models cleared.');
      onCacheCleared?.();
      await inspect(cliOverride);
    } catch (error) {
      setFailure(String(error));
    } finally {
      setClearingCache(false);
    }
  };
  const readLog = async () => {
    setReadingLog(true);
    try {
      setErrorLog(await invoke<ErrorLog>('read_kicad_asset_log'));
    } catch (error) {
      setFailure(String(error));
    } finally {
      setReadingLog(false);
    }
  };
  const total = progress?.total ?? details?.conversionJobs ?? 0;
  const done = progress?.done ?? 0;
  const pct = total ? Math.min(100, Math.round(done / total * 100)) : 0;

  return (
    <div className="asset-setup-screen" role="dialog" aria-modal="true" aria-label="3D model settings">
      <div className="asset-setup-card">
        <div className="asset-setup-brand">
          <div><strong>3D Models</strong><small>SETTINGS</small></div>
          <button className="tiny-icon" title="Close settings" aria-label="Close settings" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {phase === 'checking' ? (
          <div className="asset-setup-loading" role="status">
            <LoaderCircle className="asset-setup-spin" size={28} />
            <h2>Checking available models…</h2>
          </div>
        ) : (
          <>
            <div className="asset-setup-heading">
              {phase === 'running' || phase === 'cancelling'
                ? <LoaderCircle className="asset-setup-spin" size={25} />
                : phase === 'missing' || phase === 'error' ? <AlertCircle size={25} />
                : <Check size={25} />}
              <div>
                <h2>{phase === 'cancelling' ? 'Stopping model preparation…'
                  : phase === 'cancelled' ? 'Preparation stopped'
                  : phase === 'running' ? 'Preparing all 3D models'
                  : phase === 'complete' ? 'Models are ready'
                  : phase === 'missing' ? 'KiCad was not found'
                  : phase === 'error' ? 'Some models could not be prepared'
                  : 'Prepare all 3D models'}</h2>
                <p>ProtoCad prepares 3D parts as you use them. You can also prepare the entire KiCad collection ahead of time.</p>
              </div>
            </div>
            <p className="asset-setup-note">
              Preparing everything can take <strong>1–2 hours</strong>, depending on your computer and
              the models installed. It allows models to load faster when you add them to an assembly.
              This is optional, and you can keep using ProtoCad without it.
            </p>
            {details?.installed && <div className="asset-setup-details">
              <span>KiCad</span><strong>{details.version}</strong>
              <span>Models found</span><strong>{details.conversionJobs.toLocaleString()}</strong>
              <span>Already prepared</span><strong>{details.completedModels.toLocaleString()}</strong>
            </div>}
            {(phase === 'running' || phase === 'cancelling') && <>
              <div className="asset-setup-progress-header">
                <span>Preparing models</span><strong>{progress ? pct + '%' : 'Starting…'}</strong>
              </div>
              <div className="asset-setup-progress" role="progressbar"
                aria-label="Preparing models" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                <div style={{ width: pct + '%' }} />
              </div>
              <div className="asset-setup-metrics">
                <div><strong>{done.toLocaleString()} / {total.toLocaleString()}</strong><small>Processed</small></div>
                <div><strong>{(progress?.converted ?? 0).toLocaleString()}</strong><small>New</small></div>
                <div><strong>{(progress?.failed ?? 0).toLocaleString()}</strong><small>Failed</small></div>
              </div>
              <div className="asset-setup-eta">
                <Clock3 size={18} />
                <div><strong>{timeHuman(progress?.etaSeconds ?? null)}</strong><small>Estimated remaining</small></div>
                <span>{timeHuman(progress?.elapsedSeconds ?? 0)} elapsed</span>
              </div>
            </>}
            {phase === 'cancelled' && <p className="asset-setup-note">
              Completed models have been kept. You can resume preparing the rest whenever you want.
            </p>}
            {phase === 'missing' && <p className="asset-setup-warning">
              {details?.message ?? 'Choose the KiCad installation to prepare its models.'}
            </p>}
            {phase === 'error' && <p className="asset-setup-error">
              {failure ?? 'Model preparation did not finish.'} The error log is saved on your computer.
            </p>}
            {failure && phase !== 'error' && <p className="asset-setup-error">{failure}</p>}
            {info && <p className="asset-setup-note" role="status">{info}</p>}}
            {errorLog && <div className="asset-log">
              <strong>Error log</strong>
              <small>{errorLog.path}</small>
              <textarea readOnly value={errorLog.contents || 'No errors recorded yet.'}
                aria-label="3D model error log" rows={9} />
            </div>}
            <div className="asset-setup-actions">
              <button className="asset-setup-outline" onClick={() => void readLog()} disabled={readingLog}>
                {readingLog ? 'Opening…' : 'View error log'}
              </button>
              {phase === 'missing' && <button className="asset-setup-outline" onClick={() => void chooseKiCad()}>
                <FolderOpen size={15} /> Find KiCad
              </button>}
              {phase === 'running' && <button className="asset-setup-outline"
                onClick={() => void cancelPreparation()}>Cancel preparation</button>}
              {phase === 'cancelling' && <button className="asset-setup-outline" disabled>Stopping…</button>}
              {phase === 'error' && <button className="asset-setup-outline" onClick={() => void inspect()}>
                <RefreshCcw size={15} /> Check again
              </button>}
              {(phase === 'ready' || phase === 'complete' || phase === 'error' || phase === 'cancelled') &&
                <button className="asset-setup-primary" onClick={() => void prepareAll()}>
                  {phase === 'complete' ? 'Check for new models'
                    : phase === 'error' ? 'Retry failed models'
                    : phase === 'cancelled' ? 'Resume preparation' : 'Prepare all'}
                </button>}
              <button className="asset-setup-outline" disabled={clearingCache ||
                phase === 'running' || phase === 'cancelling'}
                onClick={() => void clearCache()}>
                {clearingCache ? 'Clearing…' : 'Clear cache'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
