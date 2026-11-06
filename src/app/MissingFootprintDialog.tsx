import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { AlertTriangle, CheckCircle2, ClipboardCopy, FileText, FolderOpen, RefreshCcw, X } from 'lucide-react';
import type { KiCadImport, PhysicalFootprint } from '../domain/document';

export interface MissingFootprint {
  id: string;
  references: string[];
  reason: string;
  searched: string[];
}
export interface FootprintRepairResult {
  footprints: Record<string, PhysicalFootprint>;
  missing: MissingFootprint[];
  diagnosticsPath: string;
  registeredLibraries: Record<string,string>;
}
interface DiagnosticReport { path: string; contents: string }

function componentIds(source: KiCadImport): [string, string[]][] {
  const aliases = new Map<string, Set<string>>();
  for (const component of source.components) {
    if (!component.footprint) continue;
    if (!aliases.has(component.footprint)) aliases.set(component.footprint, new Set());
    aliases.get(component.footprint)!.add(component.reference);
  }
  return [...aliases].map(([id, refs]) => [id, [...refs]]);
}

export function MissingFootprintDialog({ source, onRepair, onClose }: {
  source: KiCadImport;
  onRepair: (result: FootprintRepairResult) => void;
  onClose: () => void;
}) {
  const [missing, setMissing] = useState<MissingFootprint[]>(source.missingFootprints ?? []);
  const [activeId, setActiveId] = useState(source.missingFootprints?.[0]?.id ?? '');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registered, setRegistered] = useState<Record<string,string>>({});
  const [diagnostics, setDiagnostics] = useState<DiagnosticReport | null>(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [showAliases, setShowAliases] = useState(false);

  const allIds = componentIds(source);
  const active = missing.find(item => item.id === activeId) ?? missing[0];
  const registeredRows = Object.entries(registered).sort(([a],[b]) => a.localeCompare(b));

  const resolve = async (footprintId?: string, location?: string, kind?: 'library' | 'file') => {
    setRunning(true);
    setError(null);
    try {
      const result = await invoke<FootprintRepairResult>('repair_kicad_footprints', {
        projectPath: source.sourcePath,
        ids: allIds,
        footprintId: footprintId ?? null,
        location: location ?? null,
        kind: kind ?? null,
      });
      setMissing(result.missing);
      setRegistered(result.registeredLibraries);
      setActiveId(current => result.missing.some(m => m.id === current)
        ? current : result.missing[0]?.id ?? '');
      onRepair(result);
      if (result.missing.length === 0) onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setRunning(false);
    }
  };

  // Recheck using KiCad's own library tables when opening this dialog.
  // This is one initial scan per project, not an effect that repeats as the
  // imported geometry is updated in the editor.
  useEffect(() => {
    if (isTauri()) void resolve();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source.sourcePath]);

  const selectLocation = async (kind: 'library' | 'file') => {
    if (!active) return;
    try {
      const selected = await open(kind === 'library' ? {
        title: `Find library for ${active.id}`, directory: true, multiple: false,
      } : {
        title: `Find footprint ${active.id}`, directory: false, multiple: false,
        filters: [{ name:'KiCad footprint', extensions: ['kicad_mod'] }],
      });
      if (typeof selected === 'string') await resolve(active.id,selected,kind);
    } catch (err) { setError(String(err)); }
  };

  const loadDiagnostics = async () => {
    setShowDiagnostics(true);
    setError(null);
    try {
      setDiagnostics(await invoke<DiagnosticReport>('read_kicad_import_diagnostics'));
    } catch (err) { setError(String(err)); }
  };
  const exportDiagnostics = async () => {
    try {
      const path = await save({
        title:'Save KiCad footprint diagnostics',
        defaultPath:'protocad-footprint-diagnostics.log',
        filters: [{ name:'Text diagnostics',extensions:['log','txt'] }],
      });
      if (typeof path !== 'string') return;
      await invoke('export_kicad_import_diagnostics',{ destination:path });
    } catch (err) { setError(String(err)); }
  };
  const copyDiagnostics = async () => {
    if (!diagnostics) return;
    try { await navigator.clipboard.writeText(diagnostics.contents); }
    catch (err) { setError(String(err)); }
  };

  return (
    <div className="footprint-repair-overlay" role="presentation" onMouseDown={event => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="footprint-repair-dialog" role="dialog" aria-modal="true"
        aria-label="Resolve missing KiCad footprints">
        <header className="footprint-repair-header">
          <div><div className="footprint-repair-title"><AlertTriangle size={18}/>
            <strong>Resolve missing footprints</strong></div>
            <p>{missing.length} footprint {missing.length === 1 ? 'definition' : 'definitions'} missing.
              Your schematic was imported, but these parts cannot be shown accurately in 3D.</p></div>
          <button aria-label="Close" title="Close" onClick={onClose}><X size={17}/></button>
        </header>
        <div className="footprint-repair-body">
          <div className="footprint-repair-list" aria-label="Unresolved footprints">
            {missing.map(item => <button key={item.id}
              className={item.id === active?.id ? 'selected' : ''}
              onClick={() => setActiveId(item.id)}>
              <strong>{item.id}</strong>
              <span>{item.references.join(', ')}</span>
            </button>)}
            {missing.length === 0 && <p className="footprint-repair-success">
              <CheckCircle2 size={16}/> All footprints resolved.</p>}
          </div>
          <div className="footprint-repair-details">
            {active ? <>
              <strong>{active.id}</strong>
              <p>{active.reason}</p>
              <div className="footprint-repair-alias">
                <span>KiCad library</span><code>{active.id.split(':')[0]}</code>
              </div>
              <p className="footprint-repair-explanation">
                ProtoCad searches KiCad's registered footprint libraries automatically.
                If this custom library was moved or is not registered, locate its
                <code>.pretty</code> folder or the individual <code>.kicad_mod</code> file.
                The association will be remembered for the other components.
              </p>
              <div className="footprint-repair-options">
                <button disabled={running} onClick={() => void selectLocation('library')}>
                  <FolderOpen size={15}/> Locate library folder
                </button>
                <button disabled={running} onClick={() => void selectLocation('file')}>
                  <FileText size={15}/> Locate footprint file
                </button>
              </div>
              <details className="footprint-repair-search">
                <summary>Locations checked ({active.searched.length})</summary>
                <div>{active.searched.map(path => <code key={path}>{path}</code>)}</div>
              </details>
            </> : <p>All component footprints were found.</p>}
            {error && <p className="footprint-repair-error" role="alert">{error}</p>}
          </div>
        </div>
        <div className="footprint-repair-tools">
          <button onClick={() => setShowAliases(v => !v)} aria-expanded={showAliases}>
            Registered libraries ({registeredRows.length})
          </button>
          <button onClick={() => void loadDiagnostics()}>View diagnostics</button>
          <button onClick={() => void exportDiagnostics()}>Export log</button>
        </div>
        {showAliases && <div className="footprint-repair-registered">
          {registeredRows.length ? registeredRows.map(([name,path]) =>
            <div key={name}><strong>{name}</strong><code>{path}</code></div>)
            : <p>No registered library mappings were discovered.</p>}
        </div>}
        {showDiagnostics && <div className="footprint-repair-log">
          <div><strong>Import diagnostics</strong>
            <button onClick={() => void copyDiagnostics()} disabled={!diagnostics}>
              <ClipboardCopy size={14}/> Copy
            </button></div>
          {diagnostics && <small>{diagnostics.path}</small>}
          <textarea readOnly value={diagnostics?.contents ?? 'Loading diagnostics…'} rows={7}
            aria-label="Footprint diagnostics"/>
        </div>}
        <footer className="footprint-repair-footer">
          <button onClick={onClose}>Continue without footprints</button>
          <button className="footprint-repair-primary" disabled={running}
            onClick={() => void resolve()}>
            <RefreshCcw size={15}/> {running ? 'Searching…' : 'Retry all'}
          </button>
        </footer>
      </section>
    </div>
  );
}
