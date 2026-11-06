import { create } from 'zustand';
import {
  createDocument, holePosition, DEFAULT_WIRE_DIAMETER,
  type BoardHole, type ProjectDocument, type WirePath, type KiCadImport, type MissingFootprint, type PhysicalFootprint,
} from '../domain/document';
import { axisFor, type ExtrusionDirection } from '../domain/geometry';
import { dragWireRoute } from '../domain/route-drag';

export type ActiveTool = 'select' | 'wire' | 'place';

/** Snapshot equality, not wire count, defines whether the assembly is modified. */
export function isDocumentDirty(state: Pick<EditorState, 'document' | 'savedSnapshot'>): boolean {
  return JSON.stringify(state.document) !== state.savedSnapshot;
}

const initialDocument = createDocument();

interface EditorState {
  document: ProjectDocument;
  /** Last successfully loaded or manually saved version, independent of recovery snapshots. */
  savedSnapshot: string;
  /** User-chosen native file path. Null means Save must open a file picker. */
  projectPath: string | null;
  markSaved: (document: ProjectDocument, path: string) => void;
  history: ProjectDocument[];
  future: ProjectDocument[];
  tool: ActiveTool;
  activeWireId: string | null;
  selectedWireId: string | null;
  selectedComponentId: string | null;
  selectComponent: (id: string) => void;
  placeSelectedComponent: (hole: BoardHole) => void;
  rotateSelectedComponent: () => void;
  flipSelectedComponent: () => void;
  unplaceSelectedComponent: () => void;
  importKiCad: (data: KiCadImport) => void;
  resolveKiCadFootprints: (result: {
    footprints: Record<string, PhysicalFootprint>;
    missing: MissingFootprint[];
    diagnosticsPath: string;
  }) => void;
  hoveredHole: BoardHole | null;
  selectedHole: BoardHole | null;
  shortcutOpen: boolean;
  notice: string | null;
  setTool: (tool: ActiveTool) => void;
  setHoveredHole: (hole: BoardHole | null) => void;
  startWire: (hole: BoardHole) => void;
  extendActiveWire: (direction: ExtrusionDirection, signedSteps: number) => boolean;
  commitWireDrag: (next: WirePath) => boolean;
  finishCurrentWire: () => void;
  selectWire: (id: string) => void;
  selectBoard: () => void;
  resumeWire: (id: string) => void;
  deleteWire: (id: string) => void;
  renameProject: (name: string) => void;
  finishWire: () => void;
  setShortcutOpen: (open: boolean) => void;
  setNotice: (notice: string | null) => void;
  setDocument: (document: ProjectDocument, path?: string | null) => void;
  undo: () => void;
  redo: () => void;
}

function pushDocument(state: EditorState, document: ProjectDocument) {
  return { document, history: [...state.history, state.document].slice(-100), future: [] };
}

export const useEditor = create<EditorState>((set, get) => ({
  document: initialDocument,
  savedSnapshot: JSON.stringify(initialDocument),
  projectPath: null,
  history: [],
  future: [],
  tool: 'select',
  activeWireId: null,
  selectedWireId: null,
  selectedComponentId: null,
  hoveredHole: null,
  selectedHole: null,
  shortcutOpen: false,
  notice: null,

  setTool: (tool) => set({
    tool, activeWireId: tool === 'wire' ? get().activeWireId : null, shortcutOpen: false,
    notice: tool === 'place' && !get().selectedComponentId
      ? 'Select a KiCad component before placing it.' : null,
  }),
  setHoveredHole: (hole) => set({ hoveredHole: hole }),
  selectComponent: (id) => set((state) => {
    if (!state.document.kicad?.components.some(component => component.id === id)) return {};
    return { selectedComponentId: id, selectedWireId: null, selectedHole: null };
  }),
  placeSelectedComponent: (hole) => set((state) => {
    const componentId = state.selectedComponentId;
    if (!componentId || !state.document.kicad?.components.some(c => c.id === componentId)) {
      return { notice: 'Choose an imported KiCad component first.', tool: 'select' };
    }
    const board = state.document.board;
    if (!Number.isInteger(hole.column) || !Number.isInteger(hole.row)
      || hole.column < 0 || hole.row < 0 || hole.column >= board.columns || hole.row >= board.rows) {
      return { notice: 'Component anchor must be on a drilled board hole.' };
    }
    const existing = state.document.placements ?? [];
    const previous = existing.find(p => p.componentId === componentId);
    if (previous?.anchorHole.column === hole.column && previous.anchorHole.row === hole.row) {
      return { tool: 'select', notice: 'Component already at this hole.' };
    }
    const placement = previous
      ? { ...previous, anchorHole: { ...hole } }
      : { componentId, anchorHole: { ...hole }, rotationQuarterTurns: 0 as const, side: 'top' as const };
    return {
      ...pushDocument(state, {
        ...state.document,
        placements: [...existing.filter(p => p.componentId !== componentId), placement],
      }),
      tool: 'select', activeWireId: null, selectedHole: null, selectedWireId: null,
      notice: previous ? 'Component moved. Undo with Ctrl+Z.' : 'Component placed. Undo with Ctrl+Z.',
    };
  }),
  rotateSelectedComponent: () => set((state) => {
    const id = state.selectedComponentId;
    if (!id || !(state.document.placements ?? []).some(p => p.componentId === id)) {
      return { notice: 'Place this component before rotating it.' };
    }
    return {
      ...pushDocument(state, {
        ...state.document,
        placements: state.document.placements!.map(p =>
          p.componentId === id
            ? { ...p, rotationQuarterTurns: ((p.rotationQuarterTurns + 1) % 4) as 0 | 1 | 2 | 3 }
            : p),
      }),
      notice: null,
    };
  }),
  flipSelectedComponent: () => set((state) => {
    const id = state.selectedComponentId;
    if (!id || !(state.document.placements ?? []).some(p => p.componentId === id)) return {};
    return {
      ...pushDocument(state, {
        ...state.document,
        placements: state.document.placements!.map(placement => placement.componentId === id
          ? { ...placement, side: placement.side === 'top' ? 'bottom' as const : 'top' as const }
          : placement),
      }),
      notice: null,
    };
  }),
  unplaceSelectedComponent: () => set((state) => {
    const id = state.selectedComponentId;
    if (!id || !(state.document.placements ?? []).some(p => p.componentId === id)) return {};
    return {
      ...pushDocument(state, {
        ...state.document,
        placements: state.document.placements!.filter(p => p.componentId !== id),
      }),
      tool: 'select', notice: 'Placement removed. Undo with Ctrl+Z.',
    };
  }),
  importKiCad: (data) => set((state) => ({
    ...pushDocument(state, { ...state.document, kicad: data }),
    selectedComponentId: null, selectedWireId: null, selectedHole: null,
    activeWireId: null, tool: 'select', notice: null,
  })),
  resolveKiCadFootprints: (result) => set(state => {
    const source = state.document.kicad;
    if (!source) return {};
    return {
      ...pushDocument(state, {
        ...state.document,
        kicad: {
          ...source,
          footprints: { ...source.footprints, ...result.footprints },
          missingFootprints: result.missing,
          diagnosticsPath: result.diagnosticsPath,
        },
      }),
      notice: null,
    };
  }),
  setNotice: (notice) => set({ notice }),
  setShortcutOpen: (shortcutOpen) => set({ shortcutOpen }),
  startWire: (hole) => {
    if (get().tool === 'place') { get().placeSelectedComponent(hole); return; }
    set((state) => {
    if (state.tool !== 'wire') {
      return { selectedHole: hole, selectedWireId: null, activeWireId: null };
    }
    // Only one conductor may be actively extruded. A second board click must
    // never silently abandon the current route or create a new wire.
    if (state.activeWireId) return {};
    const [x, , z] = holePosition(state.document.board, hole);
    const wire: WirePath = {
      id: crypto.randomUUID(),
      netId: null,
      diameterMm: DEFAULT_WIRE_DIAMETER,
      points: [[x, 0.06, z], [x, DEFAULT_WIRE_DIAMETER * 2, z]],
      heading: [1, 0],
      start: { kind: 'boardHole', hole },
      end: { kind: 'open' },
    };
    return {
      ...pushDocument(state, {
        ...state.document, wires: [...state.document.wires, wire],
      }),
      activeWireId: wire.id,
      selectedWireId: wire.id,
      selectedHole: null,
      notice: null,
    };
    });
  },
  extendActiveWire: (direction, signedSteps) => {
    const state = get();
    const wire = state.document.wires.find((w) => w.id === state.activeWireId);
    if (!wire) return false;
    const updated = dragWireRoute(wire, axisFor(direction, wire.heading), signedSteps, state.document.board);
    if (!updated) return false;
    set({
      ...pushDocument(state, {
        ...state.document,
        wires: state.document.wires.map((w) => w.id === wire.id ? updated : w),
      }),
      notice: null,
    });
    return true;
  },
  commitWireDrag: (next) => {
    const state = get();
    if (!state.activeWireId || next.id !== state.activeWireId ||
      !state.document.wires.some(wire => wire.id === next.id)) return false;
    set({
      ...pushDocument(state, {
        ...state.document,
        wires: state.document.wires.map(wire => wire.id === next.id ? next : wire),
      }),
      notice: null,
    });
    return true;
  },
  selectWire: (id) => set((state) => {
    if (!state.document.wires.some((wire) => wire.id === id)) return {};
    if (state.activeWireId && state.activeWireId !== id) {
      return { notice: 'Press Space to finish the current wire before selecting another.' };
    }
    return {
      selectedWireId: id,
      selectedComponentId: null,
      selectedHole: null,
      activeWireId: state.tool === 'wire' ? id : null,
    };
  }),
  selectBoard: () => set((state) => state.activeWireId
    ? { notice: 'Press Space to finish the current wire before selecting the board.' }
    : { selectedWireId: null, selectedComponentId: null, selectedHole: null, activeWireId: null }),
  resumeWire: (id) => set((state) => {
    if (!state.document.wires.some((wire) => wire.id === id)) return {};
    if (state.activeWireId && state.activeWireId !== id) {
      return { notice: 'Press Space to finish the current wire before resuming another.' };
    }
    return {
      selectedWireId: id,
      selectedHole: null,
      activeWireId: id,
      tool: 'wire',
      shortcutOpen: false,
      notice: null,
    };
  }),
  deleteWire: (id) => set((state) => {
    if (!state.document.wires.some((wire) => wire.id === id)) return {};
    return {
      ...pushDocument(state, {
        ...state.document,
        wires: state.document.wires.filter((wire) => wire.id !== id),
      }),
      selectedWireId: state.selectedWireId === id ? null : state.selectedWireId,
      activeWireId: state.activeWireId === id ? null : state.activeWireId,
      notice: 'Wire deleted. Undo with Ctrl+Z.',
    };
  }),
  renameProject: (name) => set((state) => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === state.document.name) return {};
    return pushDocument(state, { ...state.document, name: trimmed });
  }),
  finishCurrentWire: () => set((state) => state.tool === 'wire'
    ? { activeWireId: null, selectedWireId: null, shortcutOpen: false, notice: null }
    : {}),
  finishWire: () => set({ activeWireId: null, tool: 'select', shortcutOpen: false }),
  markSaved: (savedDocument, path) => set((state) =>
    state.document.id !== savedDocument.id ? {} : {
      savedSnapshot: JSON.stringify(savedDocument),
      projectPath: path,
    }),
  setDocument: (document, path = null) => set({
    document, savedSnapshot: JSON.stringify(document), projectPath: path,
    history: [], future: [], selectedComponentId: null, selectedWireId: null,
    activeWireId: null, selectedHole: null, hoveredHole: null,
    shortcutOpen: false, tool: 'select', notice: null,
  }),
  undo: () => set((state) => {
    if (!state.history.length) return {};
    const previous = state.history[state.history.length - 1];
    return {
      document: previous,
      selectedComponentId: previous.kicad?.components.some(component =>
        component.id === state.selectedComponentId) ? state.selectedComponentId : null,
      history: state.history.slice(0, -1),
      future: [state.document, ...state.future],
      activeWireId: previous.wires.some((wire) => wire.id === state.activeWireId)
        ? state.activeWireId : null,
      selectedWireId: previous.wires.some((wire) => wire.id === state.selectedWireId)
        ? state.selectedWireId : null,
    };
  }),
  redo: () => set((state) => {
    if (!state.future.length) return {};
    const next = state.future[0];
    return {
      document: next,
      selectedComponentId: next.kicad?.components.some(component =>
        component.id === state.selectedComponentId) ? state.selectedComponentId : null,
      history: [...state.history, state.document],
      future: state.future.slice(1),
      activeWireId: next.wires.some((wire) => wire.id === state.activeWireId)
        ? state.activeWireId : null,
      selectedWireId: next.wires.some((wire) => wire.id === state.selectedWireId)
        ? state.selectedWireId : null,
    };
  }),
}));
