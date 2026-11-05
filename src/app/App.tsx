import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import {
  Box, Cable, ChevronDown, ChevronRight, CircleHelp, FolderOpen,
  GitBranch, Layers3, MousePointer2, Redo2, Save, Undo2,
} from 'lucide-react';
import { useEditor } from './store';
import { isProjectDocument } from '../domain/document';
import { Workspace3D } from '../viewport/Workspace3D';

async function saveAssembly(): Promise<string> {
  if (!isTauri()) throw new Error('Native Save requires the ProtoCad desktop application.');
  const path = await save({
    title: 'Save ProtoCad assembly',
    filters: [{ name: 'ProtoCad assembly', extensions: ['protocad'] }],
    defaultPath: 'Untitled.protocad',
  });
  if (!path) return 'Save cancelled';
  const document = useEditor.getState().document;
  await invoke('save_project', { path, contents: JSON.stringify(document, null, 2) });
  return 'Project saved';
}

async function openAssembly(): Promise<string> {
  if (!isTauri()) throw new Error('Native Open requires the ProtoCad desktop application.');
  const path = await open({
    title: 'Open ProtoCad assembly',
    multiple: false,
    directory: false,
    filters: [{ name: 'ProtoCad assembly', extensions: ['protocad'] }],
  });
  if (typeof path !== 'string') return 'Open cancelled';
  const contents = await invoke<string>('load_project', { path });
  const value: unknown = JSON.parse(contents);
  if (!isProjectDocument(value)) throw new Error('Project contents are not a valid ProtoCad document.');
  useEditor.getState().setDocument(value);
  return 'Project loaded';
}

function ProjectTree() {
  const { document, selectedWireId, selectWire } = useEditor((s) => ({
    document: s.document,
    selectedWireId: s.selectedWireId,
    selectWire: s.selectWire,
  }));
  const [expanded, setExpanded] = useState({ board: true, components: true, nets: true, wires: true });

  const toggle = (key: keyof typeof expanded) =>
    setExpanded((current) => ({ ...current, [key]: !current[key] }));

  return (
    <aside className="tree-panel">
      <div className="panel-heading">
        <span>DESIGN TREE</span>
        <span className="panel-chip">ASSEMBLY</span>
      </div>
      <div className="project-heading"><FolderOpen size={16} /><span>{document.name}</span></div>
      <div className="tree-scroll">
        <button className="tree-row tree-parent" onClick={() => toggle('board')}>
          {expanded.board ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <Layers3 size={16} /><span>Board</span>
        </button>
        {expanded.board && <div className="tree-child">{document.board.label}
          <span className="tree-meta">{document.board.pitchMm} mm pitch</span>
        </div>}
        <button className="tree-row tree-parent" onClick={() => toggle('components')}>
          {expanded.components ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <Box size={16} /><span>Components</span><span className="tree-count">0</span>
        </button>
        {expanded.components && <div className="tree-child muted">
          KiCad project import comes next
        </div>}
        <button className="tree-row tree-parent" onClick={() => toggle('nets')}>
          {expanded.nets ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <GitBranch size={16} /><span>Nets</span><span className="tree-count">0</span>
        </button>
        {expanded.nets && <div className="tree-child muted">No KiCad netlist imported</div>}
        <button className="tree-row tree-parent" onClick={() => toggle('wires')}>
          {expanded.wires ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <Cable size={16} /><span>Wires</span>
          <span className="tree-count">{document.wires.length}</span>
        </button>
        {expanded.wires && document.wires.length === 0 &&
          <div className="tree-child muted">Press W, then select a board hole</div>}
        {expanded.wires && document.wires.map((wire, index) =>
          <button
            key={wire.id}
            className={selectedWireId === wire.id ? 'tree-child tree-wire active' : 'tree-child tree-wire'}
            onClick={() => selectWire(wire.id)}
          >
            <span className="wire-swatch" />
            Wire {index + 1}
            <span className="tree-meta">Open</span>
          </button>)}
      </div>
      <div className="tree-footer">ProtoCad · Workspace prototype 0.1</div>
    </aside>
  );
}

function Shortcuts() {
  const shortcutOpen = useEditor((s) => s.shortcutOpen);
  const setShortcutOpen = useEditor((s) => s.setShortcutOpen);
  const setTool = useEditor((s) => s.setTool);
  const finishWire = useEditor((s) => s.finishWire);
  const activeWireId = useEditor((s) => s.activeWireId);
  if (!shortcutOpen) return null;
  return (
    <div className="shortcut-bar" role="menu" aria-label="Shortcut bar">
      <button onClick={() => { setTool('select'); setShortcutOpen(false); }}>
        <MousePointer2 size={17} /> Select
      </button>
      <button onClick={() => { setTool('wire'); setShortcutOpen(false); }}>
        <Cable size={17} /> Wire
      </button>
      {activeWireId && <button onClick={finishWire}>
        <Box size={17} /> Finish wire
      </button>}
    </div>
  );
}

function Toolbar() {
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const history = useEditor((s) => s.history);
  const future = useEditor((s) => s.future);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const setNotice = useEditor((s) => s.setNotice);
  const [help, setHelp] = useState(false);
  const run = async (action: () => Promise<string>) => {
    try { setNotice(await action()); }
    catch (error) { setNotice(error instanceof Error ? error.message : String(error)); }
  };
  return (
    <>
      <div className="toolbar">
        <div className="toolbar-group">
          <button className={tool === 'select' ? 'tool active' : 'tool'} title="Select (Esc)"
            onClick={() => setTool('select')}><MousePointer2 size={17} /><span>Select</span></button>
          <button className={tool === 'wire' ? 'tool active' : 'tool'} title="Wire (W)"
            onClick={() => setTool('wire')}><Cable size={17} /><span>Wire</span><kbd>W</kbd></button>
        </div>
        <div className="toolbar-separator" />
        <div className="toolbar-group">
          <button className="icon-button" title="Undo (Ctrl+Z)" onClick={undo}
            disabled={!history.length}><Undo2 size={18} /></button>
          <button className="icon-button" title="Redo (Ctrl+Y)" onClick={redo}
            disabled={!future.length}><Redo2 size={18} /></button>
        </div>
        <div className="toolbar-spacer" />
        <div className="toolbar-group">
          <button className="tool subtle" onClick={() => void run(openAssembly)}><FolderOpen size={16} /> Open</button>
          <button className="tool subtle" onClick={() => void run(saveAssembly)}><Save size={16} /> Save</button>
          <button className="icon-button" title="Help" onClick={() => setHelp((prev) => !prev)}>
            <CircleHelp size={18} />
          </button>
        </div>
      </div>
      {help && <div className="help-panel">
        <strong>Workspace controls</strong>
        <p>W: wire tool. Select a hole, then drag a directional arrow to extrude.</p>
        <p>S: rectangular shortcut bar. Esc: finish editing.</p>
        <p>Middle drag: orbit. Right drag: pan. Wheel: inverted zoom.</p>
        <p>Ctrl+Z / Ctrl+Y: undo / redo.</p>
        <p>Open wires are intentional. Electrical validation is not yet implemented.</p>
      </div>}
    </>
  );
}

export function App() {
  const tool = useEditor((s) => s.tool);
  const selectedHole = useEditor((s) => s.selectedHole);
  const activeWireId = useEditor((s) => s.activeWireId);
  const notice = useEditor((s) => s.notice);

  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (event.target instanceof HTMLElement &&
        (event.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName))) {
        return;
      }
      const editor = useEditor.getState();
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) editor.redo(); else editor.undo();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        editor.redo();
      } else if (event.key === 'Escape') {
        editor.finishWire();
        editor.setShortcutOpen(false);
      } else if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.key.toLowerCase() === 'w') editor.setTool('wire');
        if (event.key.toLowerCase() === 's') editor.setShortcutOpen(!editor.shortcutOpen);
      }
    }
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, []);

  return (
    <div className="app-shell">
      <header className="titlebar">
        <div className="brand-mark">P<span>›</span></div>
        <div className="brand-name">ProtoCad</div>
        <div className="title-divider" />
        <span className="title-tag">3D ASSEMBLY</span>
        <span className="title-right">V0.1 WORKSPACE · NOT FOR MANUFACTURING</span>
      </header>
      <Toolbar />
      <div className="main-area">
        <ProjectTree />
        <main className="viewport-panel">
          <div className="viewport-topbar">
            <span className="viewport-tab active"><Box size={15} /> Assembly</span>
            <span className="viewport-tab disabled" title="Read-only KiCad viewer planned">
              <GitBranch size={15} /> Schematic <span className="coming-soon">SOON</span>
            </span>
            <div className="viewport-topbar-spacer" />
            <span className="workplane-indicator">WORLD · MM</span>
          </div>
          <div className="viewport-content">
            <Workspace3D />
            <Shortcuts />
            <div className="viewport-hint">
              {tool === 'wire'
                ? activeWireId ? 'Drag any arrow to extrude · S for shortcuts · Esc to finish'
                  : 'Wire tool: click a board hole to start a conductor'
                : 'Select a board hole · W to start wiring · Middle-drag to orbit'}
            </div>
            <div className="viewport-scale-label">Component side · 2.54 mm grid</div>
            {notice && <div className="notice" role="status" onClick={() => useEditor.getState().setNotice(null)}>
              {notice} <span>×</span>
            </div>}
          </div>
        </main>
      </div>
      <footer className="statusbar">
        <span className="status-dot" />
        <span>{tool === 'wire' ? 'WIRE MODE' : 'SELECT MODE'}</span>
        <span className="status-divider" />
        <span>{selectedHole
          ? `Hole ${selectedHole.column + 1}, ${selectedHole.row + 1}`
          : 'No hole selected'}</span>
        <span className="status-spacer" />
        <span>Prototype geometry only · No connectivity or DRC</span>
      </footer>
    </div>
  );
}
