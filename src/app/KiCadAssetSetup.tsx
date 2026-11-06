import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import {
  AlertCircle, Check, ChevronRight, CircuitBoard, Clock3,
  FolderOpen, HardDrive, LoaderCircle, RefreshCcw,
} from 'lucide-react';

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
interface Props {
  onReady: () => void;
  projectPath?: string;
  onCancel?: () => void;
}
function bytesHuman(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  while (bytes >= 1024 && i < 3) { bytes /= 1024; i++; }
  return bytes.toFixed(bytes < 10 ? 1 : 0) + ' ' + units[i];
}
function timeHuman(s: number | null): string {
  if (s === null) return 'Calculating…';
  if (s < 1) return 'Finishing…';
  if (s < 60) return s + 's';
  if (s < 3600) return Math.floor(s / 60) + 'm ' + String(s % 60).padStart(2, '0') + 's';
  return Math.floor(s / 3600) + 'h ' + String(Math.floor(s / 60) % 60).padStart(2, '0') + 'm';
}
export function KiCadAssetSetup({ onReady, projectPath, onCancel }: Props) {
  const [phase, setPhase] = useState<'checking' | 'missing' | 'consent' | 'running' | 'error'>('checking');
  const [details, setDetails] = useState<AssetInspection | null>(null);
  const [progress, setProgress] = useState<AssetProgress | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [cliOverride, setCliOverride] = useState<string | undefined>();
  const readyRef = useRef(onReady);
  readyRef.current = onReady;

  const inspect = useCallback(async (override?: string) => {
    setPhase('checking');
    setFailure(null);
    try {
      if (!isTauri()) { readyRef.current(); return; }
      const status = projectPath
        ? await invoke<AssetInspection>('inspect_kicad_project_assets', { projectPath })
        : await invoke<AssetInspection>('inspect_kicad_assets', { cliOverride: override });
      setDetails(status);
      if (status.ready) readyRef.current();
      else setPhase(status.installed ? 'consent' : 'missing');
    } catch (error) {
      setFailure(String(error));
      setPhase('error');
    }
  }, [projectPath]);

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

  const locate = async () => {
    try {
      const choice = await open({ title: 'Locate kicad-cli.exe', multiple: false, directory: false });
      if (typeof choice === 'string') {
        setCliOverride(choice);
        await inspect(choice);
      }
    } catch (error) { setFailure(String(error)); }
  };
  const prepare = async () => {
    setPhase('running');
    setProgress(null);
    setFailure(null);
    try {
      if (projectPath) {
        await invoke('prepare_kicad_project_assets', { projectPath });
      } else {
        const result = await invoke<AssetInspection>('prepare_kicad_assets', { cliOverride });
        if (!result.ready) throw new Error('Native asset cache is not complete');
      }
      readyRef.current();
    } catch (error) {
      setFailure(String(error));
      setPhase('error');
    }
  };

  const isProject = !!projectPath;
  const total = progress?.total ?? details?.conversionJobs ?? 0;
  const done = progress?.done ?? 0;
  const pct = progress && total ? Math.min(100, Math.round(done / total * 100)) : 0;
  return (
    <div className="asset-setup-screen" role="dialog" aria-modal="true"
      aria-label={isProject ? 'Custom KiCad model preparation' : 'Initial KiCad library setup'}>
      <div className="asset-setup-card">
        <div className="asset-setup-brand">
          <CircuitBoard size={23} />
          <div><strong>ProtoCad</strong><small>{isProject ? 'PROJECT ASSET PREPARATION' : 'FIRST-LAUNCH SETUP'}</small></div>
        </div>
        {phase === 'checking' ? (
          <div className="asset-setup-loading" role="status">
            <LoaderCircle className="asset-setup-spin" size={31} />
            <h2>{isProject ? 'Checking custom models' : 'Looking for KiCad'}</h2>
            <p>Scanning installed libraries and the local GLB cache.</p>
          </div>
        ) : phase === 'missing' ? (
          <>
            <div className="asset-setup-heading">
              <AlertCircle size={27} /><div><h2>KiCad cannot be found</h2>
                <p>{details?.message ?? 'KiCad 9 or newer is required.'}</p></div>
            </div>
            <p className="asset-setup-note">
              ProtoCad needs KiCad's native C++ Open Cascade exporter to prepare all 3D assets.
              If KiCad is installed outside its usual directory, locate the kicad-cli executable.
            </p>
            {failure && <p className="asset-setup-error">{failure}</p>}
            <div className="asset-setup-actions">
              <button className="asset-setup-outline" onClick={() => void inspect()}>
                <RefreshCcw size={15} /> Retry
              </button>
              <button className="asset-setup-primary" onClick={() => void locate()}>
                <FolderOpen size={16} /> Locate KiCad
              </button>
            </div>
          </>
        ) : phase === 'consent' ? (
          <>
            <div className="asset-setup-heading">
              <Check size={27} /><div>
                <h2>{isProject ? 'Additional project models detected' : 'KiCad has been found'}</h2>
                <p>{isProject
                  ? 'These project-specific models need conversion before opening the assembly.'
                  : 'To use ProtoCad, the installed KiCad library must be indexed and all its 3D models converted once.'}</p>
              </div>
            </div>
            <div className="asset-setup-details">
              <span>KiCad version</span><strong>{details?.version}</strong>
              <span>Symbol libraries</span><strong>{details?.symbolLibraries.toLocaleString()}</strong>
              <span>Footprints</span><strong>{details?.footprintFiles.toLocaleString()}</strong>
              <span>3D model files</span><strong>{details?.modelFiles.toLocaleString()}</strong>
              <span>Unique STEP/WRL conversion jobs</span><strong>{details?.conversionJobs.toLocaleString()}</strong>
              <span>3D input size</span><strong>{bytesHuman(details?.modelBytes ?? 0)}</strong>
            </div>
            <p className="asset-setup-note">
              Rust controls KiCad's native C++ tessellation, verifies each GLB and stores it
              in a reusable local cache. Interrupted work resumes from the completed files.
              The remaining-time estimate is calculated from actual conversion speed.
            </p>
            {!!details?.warnings.length && <p className="asset-setup-warning">
              {details.warnings.slice(0, 2).join('; ')}
            </p>}
            <div className="asset-setup-actions">
              {onCancel && <button className="asset-setup-outline" onClick={onCancel}>Cancel import</button>}
              <button className="asset-setup-primary" onClick={() => void prepare()}>
                Continue <ChevronRight size={17} />
              </button>
            </div>
          </>
        ) : phase === 'running' ? (
          <>
            <div className="asset-setup-heading">
              <LoaderCircle className="asset-setup-spin" size={28} /><div>
                <h2>Preparing KiCad assets</h2>
                <p>{progress?.phase === 'indexing' ? 'Indexing symbols and footprints…'
                  : progress?.phase === 'hashing' ? 'Hashing model sources to reuse converted assets…'
                  : 'Converting STEP and VRML component models into GLB…'}</p>
              </div>
            </div>
            <div className="asset-setup-progress-header">
              <span>{progress?.phase === 'indexing' ? 'Cataloguing'
              : progress?.phase === 'hashing' ? 'Inspecting model hashes'
              : '3D model conversion'}</span>
              <strong>{progress ? pct + '%' : 'Starting…'}</strong>
            </div>
            <div className="asset-setup-progress" role="progressbar" aria-label="3D model conversion"
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <div style={{ width: pct + '%' }} />
            </div>
            <div className="asset-setup-metrics">
              <div><strong>{done.toLocaleString()} / {total.toLocaleString()}</strong><small>Processed</small></div>
              <div><strong>{(progress?.cached ?? 0).toLocaleString()}</strong><small>Cached</small></div>
              <div><strong>{(progress?.converted ?? 0).toLocaleString()}</strong><small>Converted</small></div>
            </div>
            <div className="asset-setup-eta">
              <Clock3 size={20} />
              <div><strong>{timeHuman(progress?.etaSeconds ?? null)}</strong><small>Estimated remaining</small></div>
              <span>{timeHuman(progress?.elapsedSeconds ?? 0)} elapsed</span>
            </div>
            <div className="asset-setup-current" title={progress?.source}>
              {progress?.source.split(/[\\/]/).pop() || 'Preparing queue…'}
            </div>
            {(progress?.failed ?? 0) > 0 && <p className="asset-setup-warning">
              {progress?.failed} models failed and will need attention before preparation can finish.
            </p>}
            <p className="asset-setup-note">Completed GLB files are saved immediately and survive application restarts.</p>
          </>
        ) : (
          <>
            <div className="asset-setup-heading">
              <AlertCircle size={27} /><div><h2>Preparation incomplete</h2>
                <p>Already converted assets are still cached and will not need converting again.</p></div>
            </div>
            <p className="asset-setup-error">{failure ?? 'Unknown error'}</p>
            {progress?.errors.map((error, index) =>
              <p className="asset-setup-warning" key={index}>{error}</p>)}
            <div className="asset-setup-actions">
              {onCancel && <button className="asset-setup-outline" onClick={onCancel}>Cancel import</button>}
              <button className="asset-setup-outline" onClick={() => void inspect()}>
                <RefreshCcw size={15} /> Rescan</button>
              <button className="asset-setup-primary" onClick={() => void prepare()}>
                <HardDrive size={16} /> Retry remaining</button>
            </div>
          </>
        )}
      </div>
      <div className="asset-setup-footnote">
        <HardDrive size={13} /> Local asset cache, source KiCad files are never modified
      </div>
    </div>
  );
}
