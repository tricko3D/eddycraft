import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import {
  Box, Cable, Check, ChevronDown, ChevronRight, CircleHelp, CircuitBoard,
  Command, Eye, EyeOff, FilePlus2, FolderOpen, GitBranch, Grid2X2,
  GripVertical, Info, Layers3, Maximize, Menu, MoreHorizontal,
  MousePointer2, Move3D, PanelLeftClose, PanelLeftOpen,
  PanelRightClose, PanelRightOpen, Redo2, Rotate3D, Ruler, Save as SaveIcon,
  Search, Settings2, Trash2, Undo2, Waypoints, X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEditor } from './store';
import { createDocument, holePosition, isProjectDocument } from '../domain/document';
import type { BoardDefinition, WirePath } from '../domain/document';
import { Workspace3D } from '../viewport/Workspace3D';
import type { CameraCommand, ViewPreset } from '../viewport/Workspace3D';

type RibbonTab = 'Assembly' | 'Wiring' | 'Inspect' | 'View' | 'Tools';
type CommandId =
  | 'select' | 'wire' | 'finish-wire' | 'delete-wire'
  | 'open' | 'save' | 'new' | 'undo' | 'redo'
  | 'view-isometric' | 'view-top' | 'view-bottom' | 'view-front' | 'view-left' | 'view-right'
  | 'toggle-grid' | 'toggle-browser' | 'toggle-inspector'
  | 'help' | 'import-kicad' | 'place-component' | 'move-component' | 'rotate-component'
  | 'edit-wire' | 'bend-wire' | 'junction' | 'measure' | 'highlight-net' | 'export-glb';

interface RibbonAction {
  id: CommandId;
  label: string;
  icon: LucideIcon;
  help?: string;
  disabled?: boolean;
}

interface RibbonGroup {
  title: string;
  actions: RibbonAction[];
}

const ribbonTabs: RibbonTab[] = ['Assembly', 'Wiring', 'Inspect', 'View', 'Tools'];

const ribbon: Record<RibbonTab, RibbonGroup[]> = {
  Assembly: [
    { title: 'Selection', actions: [
      { id: 'select', label: 'Select', icon: MousePointer2, help: 'Select a hole or a wire · Escape' },
      { id: 'wire', label: 'Create Wire', icon: Cable, help: 'Start manual extrusion · W' },
    ] },
    { title: 'Components · planned', actions: [
      { id: 'place-component', label: 'Place', icon: CircuitBoard, disabled: true, help: 'Available after KiCad import' },
      { id: 'move-component', label: 'Move', icon: Move3D, disabled: true, help: 'Component placement is not yet implemented' },
      { id: 'rotate-component', label: 'Rotate', icon: Rotate3D, disabled: true, help: 'Component placement is not yet implemented' },
    ] },
    { title: 'Workspace', actions: [
      { id: 'view-isometric', label: 'Isometric', icon: Box },
      { id: 'toggle-grid', label: 'Grid', icon: Grid2X2 },
    ] },
  ],
  Wiring: [
    { title: 'Manual wiring', actions: [
      { id: 'wire', label: 'Create Wire', icon: Cable, help: 'Start a conductor from a board hole · W' },
      { id: 'finish-wire', label: 'Finish Wire', icon: Check, help: 'Leave the conductor open and exit the tool' },
      { id: 'delete-wire', label: 'Delete Wire', icon: Trash2, help: 'Remove the selected wire · Delete' },
    ] },
    { title: 'Editing · planned', actions: [
      { id: 'edit-wire', label: 'Edit Segment', icon: Settings2, disabled: true },
      { id: 'bend-wire', label: 'Add Bend', icon: Waypoints, disabled: true },
      { id: 'junction', label: 'Solder Tap', icon: GitBranch, disabled: true },
    ] },
  ],
  Inspect: [
    { title: 'Physical', actions: [
      { id: 'toggle-inspector', label: 'Properties', icon: PanelRightOpen },
      { id: 'measure', label: 'Measure', icon: Ruler, disabled: true },
    ] },
    { title: 'Electrical · requires KiCad', actions: [
      { id: 'highlight-net', label: 'Highlight Net', icon: GitBranch, disabled: true },
    ] },
  ],
  View: [
    { title: 'Orientation', actions: [
      { id: 'view-isometric', label: 'Isometric', icon: Box },
      { id: 'view-top', label: 'Top', icon: Layers3 },
      { id: 'view-bottom', label: 'Bottom', icon: Layers3 },
      { id: 'view-front', label: 'Front', icon: Maximize },
      { id: 'view-left', label: 'Left', icon: Move3D },
      { id: 'view-right', label: 'Right', icon: Move3D },
    ] },
    { title: 'Workspace', actions: [
      { id: 'toggle-grid', label: 'Grid', icon: Grid2X2 },
      { id: 'toggle-browser', label: 'Browser', icon: PanelLeftOpen },
      { id: 'toggle-inspector', label: 'Inspector', icon: PanelRightOpen },
    ] },
  ],
  Tools: [
    { title: 'Project', actions: [
      { id: 'new', label: 'New Assembly', icon: FilePlus2 },
      { id: 'open', label: 'Open', icon: FolderOpen },
      { id: 'save', label: 'Save', icon: SaveIcon },
    ] },
    { title: 'Integration · planned', actions: [
      { id: 'import-kicad', label: 'Import KiCad', icon: CircuitBoard, disabled: true },
      { id: 'export-glb', label: 'Export GLB', icon: Box, disabled: true },
    ] },
    { title: 'About', actions: [
      { id: 'help', label: 'Shortcuts', icon: CircleHelp },
    ] },
  ],
};

const allActions = Array.from(
  new Map(Object.values(ribbon).flatMap((groups) =>
    groups.flatMap((group) => group.actions)).map((action) => [action.id, action])).values(),
);

const formatMm = (value: number) => value.toFixed(2);

function wireLength(wire: WirePath) {
  return wire.points.slice(1).reduce((total, point, i) => {
    const start = wire.points[i];
    return total + Math.hypot(
      point[0] - start[0], point[1] - start[1], point[2] - start[2],
    );
  }, 0);
}

async function saveAssembly(): Promise<string> {
  if (!isTauri()) throw new Error('Saving requires the ProtoCad desktop application.');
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
  if (!isTauri()) throw new Error('Opening files requires the ProtoCad desktop application.');
  const path = await open({
    title: 'Open ProtoCad assembly',
    multiple: false,
    directory: false,
    filters: [{ name: 'ProtoCad assembly', extensions: ['protocad'] }],
  });
  if (typeof path !== 'string') return 'Open cancelled';
  const contents = await invoke<string>('load_project', { path });
  const value: unknown = JSON.parse(contents);
  if (!isProjectDocument(value)) throw new Error('Not a supported ProtoCad assembly.');
  useEditor.getState().setDocument(value);
  return 'Project loaded';
}

function Brand() {
  return (
    <div className="brand">
      <div className="brand-icon" aria-hidden="true"><CircuitBoard size={20} strokeWidth={1.8} /></div>
      <span>ProtoCad</span>
      <span className="brand-version">0.1</span>
    </div>
  );
}

function Header({ onCommand, onSearch, browserOpen, inspectorOpen }: {
  onCommand: (command: CommandId) => void;
  onSearch: () => void;
  browserOpen: boolean;
  inspectorOpen: boolean;
}) {
  const name = useEditor((state) => state.document.name);
  const history = useEditor((state) => state.history.length);
  const future = useEditor((state) => state.future.length);

  return (
    <header className="app-header">
      <Brand />
      <div className="header-divider" />
      <div className="document-name" title={name}>{name}<span className="doc-extension">.protocad</span></div>
      <div className="header-spacer" />
      <button className="command-search-trigger" onClick={onSearch} title="Search commands (Ctrl+K)">
        <Search size={15} /><span>Search commands...</span><kbd>Ctrl K</kbd>
      </button>
      <div className="header-actions">
        <button className="header-icon" title="New assembly" onClick={() => onCommand('new')}><FilePlus2 size={17} /></button>
        <button className="header-icon" title="Open assembly" onClick={() => onCommand('open')}><FolderOpen size={17} /></button>
        <button className="header-icon" title="Save assembly" onClick={() => onCommand('save')}><SaveIcon size={17} /></button>
        <span className="header-divider small" />
        <button className="header-icon" title="Undo (Ctrl+Z)" onClick={() => onCommand('undo')} disabled={history === 0}><Undo2 size={17} /></button>
        <button className="header-icon" title="Redo (Ctrl+Y)" onClick={() => onCommand('redo')} disabled={future === 0}><Redo2 size={17} /></button>
        <span className="header-divider small" />
        <button className="header-icon" title="Toggle assembly browser" aria-pressed={browserOpen} onClick={() => onCommand('toggle-browser')}>
          {browserOpen ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
        </button>
        <button className="header-icon" title="Toggle properties inspector" aria-pressed={inspectorOpen} onClick={() => onCommand('toggle-inspector')}>
          {inspectorOpen ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
        </button>
      </div>
    </header>
  );
}

function CommandRibbon({ activeTab, onTabChange, onCommand, showGrid }: {
  activeTab: RibbonTab;
  onTabChange: (tab: RibbonTab) => void;
  onCommand: (command: CommandId) => void;
  showGrid: boolean;
}) {
  const tool = useEditor((state) => state.tool);
  const activeWireId = useEditor((state) => state.activeWireId);
  const selectedWireId = useEditor((state) => state.selectedWireId);

  return (
    <section className="ribbon-shell" aria-label="Command ribbon">
      <nav className="ribbon-tabs" aria-label="Ribbon tabs">
        <div className="app-menu-label"><Menu size={14} /> FILE</div>
        {ribbonTabs.map((tab) => (
          <button key={tab} className={tab === activeTab ? 'ribbon-tab active' : 'ribbon-tab'}
            onClick={() => onTabChange(tab)} aria-current={tab === activeTab ? 'page' : undefined}>{tab}</button>
        ))}
        <span className="ribbon-tab-spacer" />
        <span className="ribbon-scope"><span className="scope-dot" /> 3D ASSEMBLY</span>
      </nav>
      <div className="ribbon-content">
        {ribbon[activeTab].map((group) => (
          <div className="ribbon-group" key={group.title}>
            <div className="ribbon-group-actions">
              {group.actions.map(({ id, label, icon: Icon, disabled, help }) => {
                const unavailable = disabled || (id === 'finish-wire' && !activeWireId)
                  || (id === 'delete-wire' && !selectedWireId);
                const active = (id === 'select' && tool === 'select') ||
                  (id === 'wire' && tool === 'wire') || (id === 'toggle-grid' && showGrid);
                return (
                  <button key={id} className={active ? 'ribbon-action active' : 'ribbon-action'}
                    disabled={unavailable}
                    aria-pressed={active}
                    title={unavailable && disabled ? `${label} · Not implemented yet` : help || label}
                    onClick={() => onCommand(id)}>
                    <Icon size={20} strokeWidth={1.65} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
            <div className="ribbon-group-title">{group.title}</div>
          </div>
        ))}
        <div className="ribbon-fill" />
        <div className="ribbon-context-note">
          <span>DESIGN MODE</span>
          <strong>{activeTab === 'Wiring' ? 'Manual routing' : 'Perfboard assembly'}</strong>
          <small>Experimental workspace</small>
        </div>
      </div>
    </section>
  );
}

function TreeToggle({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button className="tree-disclosure" onClick={onClick} title={open ? 'Collapse' : 'Expand'}>
      {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
    </button>
  );
}

function ProjectTree({ showBoard, onToggleBoard, onWireMenu }: {
  showBoard: boolean;
  onToggleBoard: () => void;
  onWireMenu: (id: string, x: number, y: number) => void;
}) {
  const document = useEditor((state) => state.document);
  const selectedWireId = useEditor((state) => state.selectedWireId);
  const selectedHole = useEditor((state) => state.selectedHole);
  const selectWire = useEditor((state) => state.selectWire);
  const selectBoard = useEditor((state) => state.selectBoard);
  const [expanded, setExpanded] = useState({
    boards: true, components: true, placed: true, unplaced: true, nets: true, wires: true,
  });
  const [filter, setFilter] = useState('');

  const toggle = (key: keyof typeof expanded) =>
    setExpanded((current) => ({ ...current, [key]: !current[key] }));
  const matches = (value: string) => value.toLowerCase().includes(filter.trim().toLowerCase());
  const filteredWires = document.wires
    .map((wire, index) => ({ wire, index }))
    .filter(({ wire, index }) => matches(`Wire ${String(index + 1).padStart(3, '0')}`) || matches(wire.id));

  return (
    <aside className="browser-panel" aria-label="Assembly browser">
      <div className="panel-heading">
        <span>ASSEMBLY BROWSER</span>
        <button className="tiny-icon" title="Browser options (not available)" disabled><MoreHorizontal size={16} /></button>
      </div>
      <div className="browser-filter"><Search size={13} />
        <input placeholder="Filter browser" value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter assembly browser" />
        {filter && <button title="Clear filter" onClick={() => setFilter('')}><X size={12} /></button>}
      </div>
      <div className="browser-scroll">
        <div className="tree-root"><Box size={15} /><strong title={document.name}>{document.name}</strong></div>
        <div className="tree-section">
          <div className="tree-line depth-1">
            <TreeToggle open={expanded.boards} onClick={() => toggle('boards')} />
            <Layers3 size={15} />
            <button className="tree-line-label" onClick={() => toggle('boards')}>Boards</button>
            <span className="tree-count">1</span>
          </div>
          {expanded.boards && matches(document.board.label) && (
            <div className={selectedWireId === null && selectedHole === null ? 'tree-line depth-2 selected' : 'tree-line depth-2'}>
              <span className="tree-indent" /><CircuitBoard size={14} />
              <button className="tree-line-label" title={document.board.label} onClick={selectBoard}>{document.board.label}</button>
              <button className="tree-eye" onClick={onToggleBoard} title={showBoard ? 'Hide board' : 'Show board'} aria-label={showBoard ? 'Hide board' : 'Show board'}>
                {showBoard ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>
            </div>
          )}
        </div>
        <div className="tree-section">
          <div className="tree-line depth-1">
            <TreeToggle open={expanded.components} onClick={() => toggle('components')} />
            <Box size={15} />
            <button className="tree-line-label" onClick={() => toggle('components')}>Components</button>
            <span className="tree-count">0</span>
          </div>
          {expanded.components && (
            <>
              <div className="tree-line depth-2">
                <TreeToggle open={expanded.placed} onClick={() => toggle('placed')} />
                <Layers3 size={14} /><span className="tree-line-label">Placed</span>
                <span className="tree-count">0</span>
              </div>
              {expanded.placed && <div className="tree-message">No components placed</div>}
              <div className="tree-line depth-2">
                <TreeToggle open={expanded.unplaced} onClick={() => toggle('unplaced')} />
                <Layers3 size={14} /><span className="tree-line-label">Unplaced</span>
                <span className="tree-count">0</span>
              </div>
              {expanded.unplaced && <div className="tree-message">Requires KiCad import</div>}
            </>
          )}
        </div>
        <div className="tree-section">
          <div className="tree-line depth-1">
            <TreeToggle open={expanded.nets} onClick={() => toggle('nets')} />
            <GitBranch size={15} />
            <button className="tree-line-label" onClick={() => toggle('nets')}>Nets</button>
            <span className="tree-count">0</span>
          </div>
          {expanded.nets && <div className="tree-message">No electrical netlist loaded</div>}
        </div>
        <div className="tree-section">
          <div className="tree-line depth-1">
            <TreeToggle open={expanded.wires} onClick={() => toggle('wires')} />
            <Cable size={15} />
            <button className="tree-line-label" onClick={() => toggle('wires')}>Wires</button>
            <span className="tree-count">{document.wires.length}</span>
          </div>
          {expanded.wires && filteredWires.length === 0 && <div className="tree-message">
            {document.wires.length ? 'No matching wires' : 'Press W, then click a board hole'}
          </div>}
          {expanded.wires && filteredWires.map(({ wire, index }) => (
            <div
              className={selectedWireId === wire.id ? 'tree-line depth-2 wire-entry selected' : 'tree-line depth-2 wire-entry'}
              key={wire.id}
              onContextMenu={(event) => {
                event.preventDefault();
                selectWire(wire.id);
                onWireMenu(wire.id, event.clientX, event.clientY);
              }}
            >
              <span className="tree-indent" />
              <span className="wire-marker" />
              <button className="tree-line-label" title={wire.id} onClick={() => selectWire(wire.id)}>
                Wire {String(index + 1).padStart(3, '0')}
              </button>
              <span className="wire-open">OPEN</span>
            </div>
          ))}
        </div>
      </div>
      <div className="panel-bottom">
        <span className="panel-bottom-dot" />
        <span>Physical workspace</span>
        <span className="panel-bottom-right">{document.board.columns} × {document.board.rows}</span>
      </div>
    </aside>
  );
}

function PropertyRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return <div className="property-row"><span>{label}</span><span className={mono ? 'property-value mono' : 'property-value'} title={value}>{value}</span></div>;
}

function PropertySection({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="property-section">
      <button className="property-section-title" onClick={() => setOpen((value) => !value)}>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}{title}
      </button>
      {open && <div className="property-section-body">{children}</div>}
    </section>
  );
}

function ProjectNameEditor({ name }: { name: string }) {
  const rename = useEditor((state) => state.renameProject);
  const [value, setValue] = useState(name);
  useEffect(() => setValue(name), [name]);
  return (
    <form className="project-name-form" onSubmit={(event) => {
      event.preventDefault();
      rename(value);
      (event.currentTarget.querySelector('input') as HTMLInputElement | null)?.blur();
    }}>
      <input aria-label="Project name" value={value} maxLength={96}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => { if (value.trim()) rename(value); else setValue(name); }} />
      <button type="submit" title="Apply name"><Check size={14} /></button>
    </form>
  );
}

function Inspector({ onClose }: { onClose: () => void }) {
  const document = useEditor((state) => state.document);
  const selectedWireId = useEditor((state) => state.selectedWireId);
  const selectedHole = useEditor((state) => state.selectedHole);
  const resumeWire = useEditor((state) => state.resumeWire);
  const deleteWire = useEditor((state) => state.deleteWire);
  const wire = document.wires.find((item) => item.id === selectedWireId);
  const board = document.board;
  const holeCoordinates = selectedHole ? holePosition(board, selectedHole) : null;
  const end = wire?.points[wire.points.length - 1];

  return (
    <aside className="inspector-panel" aria-label="Properties inspector">
      <div className="panel-heading">
        <span>PROPERTIES</span>
        <button className="tiny-icon" title="Close properties" onClick={onClose}><X size={15} /></button>
      </div>
      <div className="inspector-scroll">
        <div className="inspector-selection">
          {wire ? <Cable size={19} /> : selectedHole ? <Grid2X2 size={19} /> : <CircuitBoard size={19} />}
          <div>
            <strong>{wire ? `Wire ${String(document.wires.indexOf(wire) + 1).padStart(3, '0')}` :
              selectedHole ? `Hole ${selectedHole.column + 1}, ${selectedHole.row + 1}` : board.label}</strong>
            <small>{wire ? 'Open conductor' : selectedHole ? 'Board hole' : 'Perfboard substrate'}</small>
          </div>
        </div>
        {wire ? (
          <>
            <PropertySection title="General">
              <PropertyRow label="Net" value="Unassigned (no KiCad source)" />
              <PropertyRow label="Wire type" value="Insulated · prototype" />
              <PropertyRow label="Diameter" value="0.54 mm (visual)" mono />
              <PropertyRow label="Status" value="Open endpoint" />
              <PropertyRow label="Object ID" value={wire.id.slice(0, 8)} mono />
            </PropertySection>
            <PropertySection title="Geometry">
              <PropertyRow label="Total length" value={`${formatMm(wireLength(wire))} mm`} mono />
              <PropertyRow label="Segments" value={String(wire.points.length - 1)} mono />
              <PropertyRow label="Start hole" value={`C${wire.start.hole.column + 1} · R${wire.start.hole.row + 1}`} mono />
              {end && <>
                <PropertyRow label="End X" value={`${formatMm(end[0])} mm`} mono />
                <PropertyRow label="End Y" value={`${formatMm(end[1])} mm`} mono />
                <PropertyRow label="End Z" value={`${formatMm(end[2])} mm`} mono />
              </>}
            </PropertySection>
            <PropertySection title="Termination">
              <PropertyRow label="Start" value="Board hole" />
              <PropertyRow label="End" value="Open" />
              <p className="property-note">Connection validation will be available after KiCad integration.</p>
            </PropertySection>
            <div className="inspector-actions">
              <button className="primary-action" onClick={() => resumeWire(wire.id)}><Cable size={14} /> Continue wire</button>
              <button className="secondary-action" onClick={() => deleteWire(wire.id)}><Trash2 size={14} /> Delete</button>
            </div>
          </>
        ) : selectedHole && holeCoordinates ? (
          <>
            <PropertySection title="Hole">
              <PropertyRow label="Column" value={String(selectedHole.column + 1)} mono />
              <PropertyRow label="Row" value={String(selectedHole.row + 1)} mono />
              <PropertyRow label="Pitch" value={`${formatMm(board.pitchMm)} mm`} mono />
              <PropertyRow label="Drill Ø" value={`${formatMm(board.holeRadiusMm * 2)} mm`} mono />
            </PropertySection>
            <PropertySection title="World coordinates">
              <PropertyRow label="X" value={`${formatMm(holeCoordinates[0])} mm`} mono />
              <PropertyRow label="Y" value={`${formatMm(holeCoordinates[1])} mm`} mono />
              <PropertyRow label="Z" value={`${formatMm(holeCoordinates[2])} mm`} mono />
            </PropertySection>
            <p className="property-note padded">Press W and select this hole to start a wire.</p>
          </>
        ) : (
          <>
            <PropertySection title="Assembly">
              <div className="property-control-label">Project name</div>
              <ProjectNameEditor name={document.name} />
              <PropertyRow label="Document" value="ProtoCad assembly · v1" />
            </PropertySection>
            <PropertySection title="Board geometry">
              <PropertyRow label="Columns" value={String(board.columns)} mono />
              <PropertyRow label="Rows" value={String(board.rows)} mono />
              <PropertyRow label="Hole pitch" value={`${formatMm(board.pitchMm)} mm`} mono />
              <PropertyRow label="Width" value={`${formatMm((board.columns + 1) * board.pitchMm)} mm`} mono />
              <PropertyRow label="Depth" value={`${formatMm((board.rows + 1) * board.pitchMm)} mm`} mono />
              <PropertyRow label="Thickness" value={`${formatMm(board.thicknessMm)} mm`} mono />
            </PropertySection>
            <PropertySection title="Assembly status">
              <PropertyRow label="Boards" value="1" mono />
              <PropertyRow label="Components" value="0" mono />
              <PropertyRow label="Wires" value={String(document.wires.length)} mono />
              <PropertyRow label="KiCad source" value="Not imported" />
            </PropertySection>
          </>
        )}
      </div>
      <div className="inspector-footer">
        <Info size={14} />
        <span>Prototype geometry, not manufacturing verified</span>
      </div>
    </aside>
  );
}

function ResizeGrip({ direction, onResize }: {
  direction: 'left' | 'right';
  onResize: (width: number) => void;
}) {
  const dragStart = useRef<{ x: number; width: number } | null>(null);
  const widthRef = useRef(0);
  return (
    <div className="resize-grip" role="separator" aria-orientation="vertical"
      title="Drag to resize panel"
      onPointerDown={(event) => {
        const panel = event.currentTarget.previousElementSibling && direction === 'left'
          ? event.currentTarget.previousElementSibling : event.currentTarget.nextElementSibling;
        if (!panel) return;
        const width = panel.getBoundingClientRect().width;
        dragStart.current = { x: event.clientX, width };
        widthRef.current = width;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const initial = dragStart.current;
        if (!initial) return;
        const sign = direction === 'left' ? 1 : -1;
        const width = Math.max(212, Math.min(420, initial.width + (event.clientX - initial.x) * sign));
        if (Math.abs(width - widthRef.current) >= 1) {
          widthRef.current = width;
          onResize(width);
        }
      }}
      onPointerUp={(event) => {
        dragStart.current = null;
        event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={() => { dragStart.current = null; }}
    >
      <GripVertical size={12} />
    </div>
  );
}

function ViewportToolbar({ onCommand, showGrid, preset }: {
  onCommand: (command: CommandId) => void;
  showGrid: boolean;
  preset: ViewPreset;
}) {
  return (
    <div className="viewport-hud" aria-label="Viewport camera controls">
      <div className="hud-group">
        <button className="hud-action" title="Isometric view" onClick={() => onCommand('view-isometric')} aria-pressed={preset === 'isometric'}><Box size={16} /></button>
        <button className="hud-action" title="Top view" onClick={() => onCommand('view-top')} aria-pressed={preset === 'top'}><Layers3 size={16} /></button>
        <button className="hud-action" title="Front view" onClick={() => onCommand('view-front')} aria-pressed={preset === 'front'}><Maximize size={16} /></button>
      </div>
      <span className="hud-divider" />
      <div className="hud-group">
        <button className="hud-action" title="Fit all (isometric)" onClick={() => onCommand('view-isometric')}><Maximize size={16} /></button>
        <button className="hud-action" title={showGrid ? 'Hide grid' : 'Show grid'} onClick={() => onCommand('toggle-grid')} aria-pressed={showGrid}><Grid2X2 size={16} /></button>
      </div>
      <span className="hud-divider" />
      <div className="hud-caption">SHADED <ChevronDown size={11} /></div>
    </div>
  );
}

function Shortcuts({ onCommand }: { onCommand: (command: CommandId) => void }) {
  const open = useEditor((state) => state.shortcutOpen);
  const active = useEditor((state) => state.activeWireId);
  const selected = useEditor((state) => state.selectedWireId);
  if (!open) return null;
  return (
    <div className="shortcut-bar" role="menu" aria-label="Contextual S shortcut bar">
      <div className="shortcut-key">S</div>
      <button onClick={() => onCommand('select')}><MousePointer2 size={17} /> Select</button>
      <button onClick={() => onCommand('wire')}><Cable size={17} /> Wire</button>
      {active && <button onClick={() => onCommand('finish-wire')}><Check size={17} /> Finish</button>}
      {selected && <button onClick={() => onCommand('delete-wire')}><Trash2 size={17} /> Delete</button>}
    </div>
  );
}

function CommandPalette({ query, onQuery, onClose, onCommand }: {
  query: string; onQuery: (query: string) => void;
  onClose: () => void;
  onCommand: (command: CommandId) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const items = allActions.filter((action) =>
    !action.disabled && `${action.label} ${action.id}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="palette-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div className="command-palette" role="dialog" aria-label="Search ProtoCad commands" aria-modal="true">
        <div className="palette-search"><Search size={18} />
          <input ref={input} placeholder="Search commands..." value={query}
            onChange={(event) => onQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onClose();
              if (event.key === 'Enter' && items[0]) {
                onCommand(items[0].id);
                onClose();
              }
            }} />
          <kbd>ESC</kbd>
        </div>
        <div className="palette-results">
          {items.length ? items.map(({ id, label, icon: Icon, help }) => (
            <button key={id} className="palette-item" onClick={() => { onCommand(id); onClose(); }}>
              <Icon size={17} /><span>{label}</span><small>{help || ''}</small>
            </button>
          )) : <div className="palette-empty">No matching available commands</div>}
        </div>
        <div className="palette-footer"><Command size={13} /> ProtoCad commands · Planned tools are excluded</div>
      </div>
    </div>
  );
}

function ContextMenu({ menu, onClose, onCommand }: {
  menu: { id: string; x: number; y: number };
  onClose: () => void;
  onCommand: (command: CommandId) => void;
}) {
  const resume = useEditor((state) => state.resumeWire);
  const select = useEditor((state) => state.selectWire);
  return (
    <div className="context-scrim" onClick={onClose} onContextMenu={(event) => { event.preventDefault(); onClose(); }}>
      <div className="context-menu" role="menu"
        style={{ left: Math.max(8, Math.min(menu.x, window.innerWidth - 200)), top: Math.max(8, Math.min(menu.y, window.innerHeight - 150)) }}
        onClick={(event) => event.stopPropagation()}>
        <button onClick={() => { select(menu.id); onClose(); }}><MousePointer2 size={15} /> Select wire</button>
        <button onClick={() => { resume(menu.id); onClose(); }}><Cable size={15} /> Continue routing</button>
        <div className="context-divider" />
        <button className="danger" onClick={() => { select(menu.id); onCommand('delete-wire'); onClose(); }}><Trash2 size={15} /> Delete wire</button>
      </div>
    </div>
  );
}

function StatusBar({ showGrid, showBoard }: { showGrid: boolean; showBoard: boolean }) {
  const tool = useEditor((state) => state.tool);
  const selectedHole = useEditor((state) => state.selectedHole);
  const board = useEditor((state) => state.document.board);
  const selectedWireId = useEditor((state) => state.selectedWireId);
  const activeWireId = useEditor((state) => state.activeWireId);
  const wireCount = useEditor((state) => state.document.wires.length);
  const point = selectedHole ? holePosition(board, selectedHole) : null;

  return (
    <footer className="cad-statusbar">
      <div className="ready"><span className="ready-indicator" /> {tool === 'wire' ? 'WIRE TOOL' : 'READY'}</div>
      <span className="status-divider" />
      <span>{activeWireId ? 'Extruding wire…' : selectedWireId ? '1 wire selected' : selectedHole ? '1 hole selected' : 'No selection'}</span>
      <span className="status-divider" />
      <span className="status-coordinates mono">{point
        ? `X: ${formatMm(point[0])}   Y: ${formatMm(point[1])}   Z: ${formatMm(point[2])}`
        : 'X: --   Y: --   Z: --'}</span>
      <span className="status-grow" />
      <span>{wireCount} {wireCount === 1 ? 'wire' : 'wires'}</span>
      <span className="status-divider" />
      <span>Grid: {showGrid ? 'ON' : 'OFF'}</span>
      <span className="status-divider" />
      <span>Board: {showBoard ? 'VISIBLE' : 'HIDDEN'}</span>
      <span className="status-divider" />
      <span>mm</span>
      <span className="status-divider" />
      <span className="status-warning">DRC unavailable</span>
    </footer>
  );
}

export function App() {
  const [activeTab, setActiveTab] = useState<RibbonTab>('Assembly');
  const [browserOpen, setBrowserOpen] = useState(() => window.innerWidth >= 780);
  const [inspectorOpen, setInspectorOpen] = useState(() => window.innerWidth >= 1150);
  const [browserWidth, setBrowserWidth] = useState(265);
  const [inspectorWidth, setInspectorWidth] = useState(276);
  const [showBoard, setShowBoard] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [cameraCommand, setCameraCommand] = useState<CameraCommand>({ preset: 'isometric', revision: 0 });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [contextMenu, setContextMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const tool = useEditor((state) => state.tool);
  const activeWireId = useEditor((state) => state.activeWireId);
  const notice = useEditor((state) => state.notice);
  const setNotice = useEditor((state) => state.setNotice);
  const setShortcutOpen = useEditor((state) => state.setShortcutOpen);
  const document = useEditor((state) => state.document);

  const runNative = useCallback(async (action: () => Promise<string>) => {
    try { setNotice(await action()); }
    catch (error) { setNotice(error instanceof Error ? error.message : String(error)); }
  }, [setNotice]);

  const runCommand = useCallback((command: CommandId) => {
    const state = useEditor.getState();
    switch (command) {
      case 'select': state.finishWire(); break;
      case 'wire': state.setTool('wire'); setActiveTab('Wiring'); break;
      case 'finish-wire': state.finishWire(); break;
      case 'delete-wire':
        if (state.selectedWireId) state.deleteWire(state.selectedWireId);
        break;
      case 'open': void runNative(openAssembly); break;
      case 'save': void runNative(saveAssembly); break;
      case 'new':
        if (state.document.wires.length && !window.confirm('Create a new assembly? Unsaved changes will be lost.')) break;
        state.setDocument(createDocument());
        state.setNotice('New assembly created');
        setActiveTab('Assembly');
        break;
      case 'undo': state.undo(); break;
      case 'redo': state.redo(); break;
      case 'view-isometric': case 'view-top': case 'view-bottom':
      case 'view-front': case 'view-left': case 'view-right':
        setCameraCommand((previous) => ({
          preset: command.replace('view-', '') as ViewPreset,
          revision: previous.revision + 1,
        }));
        break;
      case 'toggle-grid': setShowGrid((value) => !value); break;
      case 'toggle-browser': setBrowserOpen((value) => !value); break;
      case 'toggle-inspector': setInspectorOpen((value) => !value); break;
      case 'help': setHelpOpen((value) => !value); break;
      default: break; // Planned commands remain disabled in the UI.
    }
    state.setShortcutOpen(false);
  }, [runNative]);

  useEffect(() => {
    function onKeyboard(event: KeyboardEvent) {
      const input = event.target instanceof HTMLElement &&
        (event.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName));
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 'k') {
        event.preventDefault();
        setPaletteOpen((value) => !value);
        setPaletteQuery('');
        return;
      }
      if (event.key === 'Escape') {
        setPaletteOpen(false);
        setContextMenu(null);
        setHelpOpen(false);
        useEditor.getState().finishWire();
        useEditor.getState().setShortcutOpen(false);
        return;
      }
      if (input || paletteOpen) return;
      if ((event.ctrlKey || event.metaKey) && key === 'z') {
        event.preventDefault();
        runCommand(event.shiftKey ? 'redo' : 'undo');
      } else if ((event.ctrlKey || event.metaKey) && key === 'y') {
        event.preventDefault(); runCommand('redo');
      } else if ((event.ctrlKey || event.metaKey) && key === 's') {
        event.preventDefault(); runCommand('save');
      } else if ((event.ctrlKey || event.metaKey) && key === 'o') {
        event.preventDefault(); runCommand('open');
      } else if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        if (key === 'w') runCommand('wire');
        if (key === 's') useEditor.getState().setShortcutOpen(!useEditor.getState().shortcutOpen);
        if (event.key === 'Delete' || event.key === 'Backspace') runCommand('delete-wire');
      }
    }
    window.addEventListener('keydown', onKeyboard);
    return () => window.removeEventListener('keydown', onKeyboard);
  }, [paletteOpen, runCommand]);

  const browserStyle = useMemo(() => ({ width: browserWidth }), [browserWidth]);
  const inspectorStyle = useMemo(() => ({ width: inspectorWidth }), [inspectorWidth]);

  return (
    <div className="cad-app">
      <Header onCommand={runCommand} onSearch={() => { setPaletteOpen(true); setPaletteQuery(''); }}
        browserOpen={browserOpen} inspectorOpen={inspectorOpen} />
      <CommandRibbon activeTab={activeTab} onTabChange={setActiveTab}
        onCommand={runCommand} showGrid={showGrid} />
      <div className="work-area">
        {browserOpen && (
          <>
            <div className="browser-column" style={browserStyle}>
              <ProjectTree showBoard={showBoard} onToggleBoard={() => setShowBoard((value) => !value)}
                onWireMenu={(id, x, y) => setContextMenu({ id, x, y })} />
            </div>
            <ResizeGrip direction="left" onResize={setBrowserWidth} />
          </>
        )}
        <section className="workspace-panel">
          <div className="document-tabs">
            <button className="document-tab active"><Box size={15} /> Assembly <span className="doc-tab-dot" /></button>
            <button className="document-tab" disabled title="KiCad schematic import is not yet implemented">
              <GitBranch size={15} /> Schematic <span className="small-coming-soon">PLANNED</span>
            </button>
            <span className="document-tab-fill" />
            <span className="document-tab-label">WORKSPACE / 3D</span>
          </div>
          <div className="viewport-wrap">
            <Workspace3D showGrid={showGrid} showBoard={showBoard} cameraCommand={cameraCommand} />
            <ViewportToolbar onCommand={runCommand} showGrid={showGrid} preset={cameraCommand.preset} />
            <div className="viewport-mode">COMPONENT SIDE <span>·</span> {document.board.pitchMm.toFixed(2)} MM GRID</div>
            <Shortcuts onCommand={runCommand} />
            <div className="viewport-help">
              {tool === 'wire'
                ? activeWireId ? 'Drag a direction arrow to extend · S for shortcuts · Esc to finish'
                  : 'WIRE TOOL · Select a board hole to start'
                : 'MIDDLE DRAG  Orbit    ·    RIGHT DRAG  Pan    ·    W  Create wire'}
            </div>
            {notice && <div className="cad-toast" role="status">
              <span>{notice}</span>
              <button title="Dismiss message" onClick={() => setNotice(null)}><X size={14} /></button>
            </div>}
          </div>
        </section>
        {inspectorOpen && (
          <>
            <ResizeGrip direction="right" onResize={setInspectorWidth} />
            <div className="inspector-column" style={inspectorStyle}>
              <Inspector onClose={() => setInspectorOpen(false)} />
            </div>
          </>
        )}
      </div>
      <StatusBar showGrid={showGrid} showBoard={showBoard} />
      {paletteOpen && <CommandPalette query={paletteQuery} onQuery={setPaletteQuery}
        onClose={() => setPaletteOpen(false)} onCommand={runCommand} />}
      {contextMenu && <ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} onCommand={runCommand} />}
      {helpOpen && <div className="help-overlay" onMouseDown={(event) => {
        if (event.target === event.currentTarget) setHelpOpen(false);
      }}>
        <div className="help-dialog" role="dialog" aria-modal="true" aria-label="ProtoCad controls">
          <div className="help-title"><strong>Workspace controls</strong>
            <button className="tiny-icon" onClick={() => setHelpOpen(false)} title="Close help"><X size={16} /></button>
          </div>
          <div className="help-rows">
            <span>W</span><span>Create wire</span>
            <span>S</span><span>Contextual shortcut bar</span>
            <span>Esc</span><span>Finish routing / close menu</span>
            <span>Middle drag</span><span>Orbit camera</span>
            <span>Right drag</span><span>Pan camera</span>
            <span>Wheel</span><span>Inverted zoom</span>
            <span>Ctrl + Z / Y</span><span>Undo / redo</span>
            <span>Ctrl + K</span><span>Search commands</span>
          </div>
          <p>ProtoCad 0.1 is a physical geometry prototype. Electrical connectivity and KiCad import are not available yet.</p>
        </div>
      </div>}
    </div>
  );
}
