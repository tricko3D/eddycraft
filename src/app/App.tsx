import {PlacementPdf} from './PlacementPdf';
import {placementSheets} from '../domain/build-guide/placement-sheet';
import {placementDimensions} from '../domain/build-guide/placement-dimensions';
import {solderGuideFocusBounds,solderGuideFocusPoint} from '../domain/build-guide/solder-focus';
import {bridgePadCenters, BRIDGE_DEMO_MS} from '../domain/build-guide/bridge-animation';
import {FinishedWireSketch} from '../viewport/FinishedWireSketch';
import {wireInsertionOffset, WIRE_INSERTION_MS} from '../domain/build-guide/wire-insertion';
import {finishedWireDimensions, isWirePreparationKind, wirePreparationFocus, wirePreparationFrame, wirePreparationLabels} from '../domain/build-guide/wire-preparation';
import {assemblyDemoBoardAngle, isComponentDemo} from '../domain/build-guide/component-animation';
import {completeBuildTask, setBuildOperationsChecked, nextReadyTaskSolder, type BuildSession} from '../domain/build-guide/session';
import {deriveBuildSource} from '../domain/build-guide/source';
import {twistFocusPoints,TWIST_PREVIEW_OFFSET_Y_MM} from '../domain/build-guide/twist-animation';
import {componentWorldMeshes, modelCollisionPairs} from '../domain/mesh-collisions';
import {nextBuildGuideStage, type BuildGuideStage} from '../domain/build-guide/navigation';
import {findAccessCameraPosition} from '../domain/build-guide/access-focus';
import {findBuildAccess, type BuildAccessFinding} from '../domain/build-guide/access';
import {buildGuideReview} from '../viewport/build-guide-scene';
import {lastWirePreparationStep} from '../domain/build-guide/navigation';
import type {Vec3} from '../domain/geometry';
import {buildJointKey} from '../domain/build-guide/source';
import {planBuild, type BuildOperation} from '../domain/build-guide/planner';
import {nextBuildTaskIndex} from '../domain/build-guide/sequence';
import {projectBuild} from '../domain/build-guide/projection';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {requestSafeClose} from './window-close';
import {applyThemePreference,currentSystemThemeIsDark,loadThemePreference,resolveTheme,saveThemePreference,type ThemePreference} from './theme-preferences';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { message, open, save } from '@tauri-apps/plugin-dialog';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {listen} from '@tauri-apps/api/event';
import {
  Box, Cable, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Play, Pause, CircleCheck, CircleDashed, CircleDot, CircleHelp, CircuitBoard,
  Command, Eye, EyeOff, FilePlus2, FolderOpen, GitBranch, GitMerge, Grid2X2,
  GripVertical, Hammer, Highlighter, Layers3, Lock, Maximize, Plus,
  MousePointer2, Move3D, PanelLeftClose, PanelLeftOpen,
  PanelRightOpen, PanelRightClose, Ruler, Save as SaveIcon,
  Search, Scan, Settings2, Trash2, Waypoints, RotateCcw, Scissors, ListTree, List, Unplug, X,
} from 'lucide-react';
import {createLucideIcon} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { isDocumentDirty, useEditor } from './store';
import { RECOVERY_DEBOUNCE_MS, writeRecoverySnapshot, discardRecoverySnapshot,
  listRecoverySnapshots, readRecoverySnapshot, type RecoveryEntry } from './recovery';
import { createDocument, holePosition, isProjectDocument, DEFAULT_WIRE_DIAMETER, assemblyBoards } from '../domain/document';
import type { KiCadImport, ProjectDocument, WirePath } from '../domain/document';
import {compareKiCadSources,type KiCadSourceDiff} from '../domain/kicad-sync';
import {KiCadSourceReviewDialog} from './KiCadSourceReviewDialog';
import { SchematicViewer, type SchematicFocusRequest } from './SchematicViewer';
import {SettingsDialog} from './SettingsDialog';
import {loadKiCadAutoSync,saveKiCadAutoSync} from './settings-preferences';
import { ModelPreviewModal } from './ModelPreviewModal';
import { ApplicationLogDialog } from './ApplicationLogDialog';
import { ComponentContextMenu, MultiComponentContextMenu, type ComponentMenuAction, type ComponentMenuTarget } from './ComponentActions';
import { ConfirmUnplaceDialog } from './ConfirmUnplaceDialog';
import { commandAvailable,commandAllowedInBuildGuide } from './command-availability';
import {useCommandContext} from './use-command-context';
import { reportAppEvent } from './app-logging';
import {beginLoading} from './loading-tasks';
import {allowLoadingPaint,handOffProjectLoad,cancelProjectLoad} from './project-load-lifecycle';
import {LoadingStatus} from './LoadingStatus';
import { MissingFootprintDialog, type FootprintRepairResult } from './MissingFootprintDialog';
import { prepareProjectModels, prioritizeFootprint, clearModelResources, retryProjectModel, useModelAssets } from '../viewport/model-assets';
import { Workspace3D } from '../viewport/Workspace3D';
import { AssemblyViewControls } from './AssemblyViewControls';
import { BoardLibraryDialog } from './BoardLibraryDialog';
import { StartupDialog } from './StartupDialog';
import {recordRecentProject,loadRecentProjects,type RecentProject} from './recent-projects';
import {RecentProjectsDialog} from './RecentProjectsDialog';
import { PlaceAllDialog } from './PlaceAllDialog';
import { CadSelect } from './CadSelect';
import { DiagnosticsStatusBar } from './DiagnosticsStatusBar';
import {ElectricalInspector} from './ElectricalInspector';
import {RoutingManagerPanel,RoutingResultsPanel} from '../routing/RoutingPanels';
import {DEFAULT_ROUTE_SETTINGS,physicalRoutingKey,
  candidateValid,compareRouteCandidates,type RouteCandidate,type RouteSettings,
  type RouteProgress} from '../routing/routing-model';
import {buildNativeRequest,reviewNativeCandidate,type NativeResult} from '../routing/native-autorouter';
import {componentObstacles} from '../wiring/editor/component-obstacles';
import {SaveMergeReviewDialog} from './SaveMergeReviewDialog';
import {DiscardChangesDialog} from './DiscardChangesDialog';
import {requiresDiscardConfirmation} from './discard-confirmation';
import {wireEndIsSoldered,projectNetColor,electricalForProject,electricalNetColor} from '../domain/electrical';
import {NET_COLOR_SWATCHES,loadCustomNetSwatches,saveCustomNetSwatches,reservedColourOwner} from './net-color-palette';
import {CustomTooltipLayer} from './CustomTooltip';
import {isRoutableKiCadNet,displayKiCadNetName} from '../domain/kicad-nets';
import {netsForBrowser} from '../domain/net-browser';
import type { Diagnostic } from '../domain/diagnostics';
import {
  loadAssemblyViewSettings, saveAssemblyViewSettings, toggleAssemblyLayer,
  type AssemblyLayer, type AssemblyDisplayStyle,
} from './assembly-view-settings';
import { WindowChrome } from './WindowChrome';
import { PROJECT_DIALOG_NAME, PROJECT_EXTENSIONS, defaultProjectFilename, ensureEddySavePath, saveAsDefaultPath } from './project-file';
import type { BoardProjector, CameraCommand, ViewPreset } from '../viewport/Workspace3D';
import {toggleCameraViewSide,type CameraViewSide} from '../viewport/camera-view-side';
import {useCameraFacingSide} from './camera-facing-side';
import { isStagedOffBoard, placementExtent } from '../domain/placement-validation';
import {componentPlacementAtBoardXZ} from '../domain/component-board-transfer';
import {decideEditorCommand,modeFromSession} from '../editor/machine';
import {contextActions,type ActionContext} from '../editor/context-actions';
import {canMoveSelection} from '../editor/selection-policy';
import {selectionTarget} from '../editor/selection';
import {contextualWCommand} from './contextual-w';
import {startPointerDrag,type PointerDragSession} from '../input/pointer-controller';
import {boardPhysicalSize, boardWorldSize, rotateBoardVector} from '../domain/board-assembly';
import {boardHoleWorld, boardToWorldXZ} from '../domain/geometry/board-frames';
import {
  loadNavigationPreference, resolveNavigationInput, storeNavigationPreference,
  type NavigationInput, type NavigationPreference, type PointingDevices,
} from './navigation-input';

/** Exact paths from the user-approved anges.svg. */
const StripToolIcon=createLucideIcon('StripTool',[
  ['path',{d:'M10 3.5H6.5V7.6L19 20.5',key:'left-jaw'}],
  ['path',{d:'M14 3.5H17.5V7.6L5 20.5',key:'right-jaw'}],
  ['path',{d:'M15.3 10H21.5M21.5 7.8V12.2',key:'screw'}],
]);
const BendToolIcon=createLucideIcon('BendTool',[
  ['path',{d:'M5 19 V5 H18 V12',key:'bend'}],
]);
type RibbonTab = 'Circuit' | 'Wiring' | 'Inspect' | 'View' | 'Tools';
type ManagerTab = 'circuit' | 'routing';
type CommandId =
  | 'select' | 'wire' | 'finish-wire' | 'delete-wire' | 'cut-wire' | 'pencil-wire'
  | 'strip-wire' | 'bridge-wire' | 'delete-wire-tool' | 'unplace-component'
  | 'open' | 'save' | 'save-as' | 'settings' | 'about' | 'new' | 'undo' | 'redo' | 'open-palette'
  | 'view-isometric' | 'view-top' | 'view-bottom' | 'view-front' | 'view-left' | 'view-right'
  | 'toggle-grid' | 'toggle-browser' | 'toggle-inspector'
  | 'navigation-auto' | 'navigation-mouse' | 'navigation-trackpad'
  | 'help' | 'manage-models' | 'application-log' | 'resolve-footprints' | 'view-3d-model' | 'move-component'
  | 'edit-wire' | 'bend-wire' | 'junction' | 'measure' | 'highlight-net' | 'export-glb'
  | 'board-library' | 'place-all' | 'select-all-components' | 'select-all-wires' | 'refresh-kicad';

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

const ribbon: Record<RibbonTab, RibbonGroup[]> = {
  Circuit: [
    { title: 'Selection', actions: [
      { id: 'select', label: 'Select', icon: MousePointer2, help: 'Select a hole or a wire · Escape' },
      { id: 'wire', label: 'Wiring', icon: Cable, help: 'Start manual conductor wiring from a board hole' },
      { id: 'move-component', label: 'Move', icon: Move3D,
        help: 'Click a component or footprint to move, or move the selected group' },
    ] },
    { title: 'Workspace', actions: [
      { id: 'view-isometric', label: 'Isometric', icon: Box },
      { id: 'toggle-grid', label: 'Grid', icon: Grid2X2 },
    ] },
  ],
  Wiring: [
    { title: 'Manual wiring', actions: [
      { id: 'wire', label: 'Wiring', icon: Cable, help: 'Start a conductor from a board hole' },
      { id: 'move-component', label: 'Move', icon: Move3D,
        help: 'Click a component or footprint to move, or move the selected group' },
      { id: 'select-all-wires', label: 'Select All Wires', icon: Cable,
        help: 'Select every existing physical wire' },
      { id: 'finish-wire', label: 'Accept Wire Edit', icon: Check, help: 'Accept Wire editing and review straight vertices · Space' },
      { id: 'delete-wire', label: 'Delete Wire', icon: Trash2, help: 'Remove the selected wire · Delete' },
      { id: 'cut-wire', label: 'Pliers', icon: Scissors,
        help: 'Click once to cut, or Shift-click then click again to remove a span. Floating pieces are discarded.' },
      { id: 'pencil-wire', label: 'Bend Tool', icon: BendToolIcon,
        help: 'Snap a vertex preview to a wire segment, click to insert a bend · Escape exits Bend Tool' },
      { id: 'delete-wire-tool', label: 'Delete Tool', icon: Trash2, help: 'Click wires to delete them; stays active until Escape. Undo with Ctrl+Z.' },
      { id: 'strip-wire', label: 'Strip Tool', icon: StripToolIcon,
        help: 'Click a wire segment to toggle insulation, or Shift-click twice to strip a bounded span' },
      { id: 'bridge-wire', label: 'Bridge Tool', icon: GitMerge,
        help: 'Click two neighbouring cardinal pads to paint solder bridges; continue for chains and crosses' },
    ] },
    { title: 'Wire editing', actions: [
      { id: 'edit-wire', label: 'Edit Segment', icon: Settings2 },
      { id: 'bend-wire', label: 'Add Bend', icon: Waypoints },
      { id: 'junction', label: 'Solder Tap', icon: GitBranch },
    ] },
  ],
  Inspect: [
    { title: 'Physical', actions: [
      { id: 'toggle-inspector', label: 'Properties', icon: PanelRightOpen },
      { id: 'view-3d-model', label: 'View 3D Model', icon: Box },
      { id: 'measure', label: 'Measure', icon: Ruler, disabled: true },
    ] },
    { title: 'Electrical', actions: [
      { id: 'highlight-net', label: 'Trace Connections', icon: GitBranch },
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
      { id: 'new', label: 'New Circuit', icon: FilePlus2 },
      { id: 'open', label: 'Open', icon: FolderOpen },
      { id: 'save', label: 'Save', icon: SaveIcon },
      { id: 'refresh-kicad', label: 'Check KiCad Changes', icon: RotateCcw,
        help: 'Compare the linked KiCad project and review any source changes' },
    ] },

    { title: 'Export · planned', actions: [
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

const DONT_ASK_DISCARD_EDIT_KEY='protobo:discardEdit:skipConfirmation:v1';
function skipDiscardEditConfirmation():boolean {
  try{return window.localStorage.getItem(DONT_ASK_DISCARD_EDIT_KEY)==='true';}
  catch{return false;}
}
function rememberSkipDiscardEditConfirmation():void {
  try{window.localStorage.setItem(DONT_ASK_DISCARD_EDIT_KEY,'true');}
  catch{/* Private storage disabled, confirmation remains enabled. */}
}

// The review belongs to accepting Wire edit mode, never to saving the project.
function closeSaveMergeReview(confirmed:boolean):void {
  const state=useEditor.getState();
  if(!state.saveMergeReview)return;
  if(confirmed)state.confirmWireEditMerge();
  else state.setSaveMergeReview(null);
}

/** Manual project Save writes the working document without simplifying wires.
 * The Wire edit checkmark independently reviews redundant vertices.
 */
async function saveAssembly(forceSaveAs=false): Promise<boolean> {
  if (!isTauri()) throw new Error('Saving requires the EddyCraft desktop application.');
  const initial = useEditor.getState();
  if(initial.wireHandleDragging||initial.placementGesture){
    initial.setNotice('Finish the active drag before saving.');
    return false;
  }
  let path = forceSaveAs?null:initial.projectPath;
  if (!path) {
    path = await save({
      title: 'Save EddyCraft circuit',
      filters: [{ name: PROJECT_DIALOG_NAME, extensions: [...PROJECT_EXTENSIONS] }],
      defaultPath: forceSaveAs
        ? saveAsDefaultPath(initial.projectPath,initial.document.name)
        : defaultProjectFilename(initial.document.name),
    });
  }
  if (!path) return false;
  path = ensureEddySavePath(path);
  const document = useEditor.getState().document;
  // Obsolete dual-colour data is not included in new EddyCraft projects.
  await invoke('save_project',{path,contents:JSON.stringify(document,
    (key,value)=>key==='netSecondaryColors'?undefined:value,2)});
  if(useEditor.getState().document!==document){
    useEditor.getState().setNotice('Project changed while saving. Save again to capture the latest edits.');
    return false;
  }
  useEditor.getState().markSaved(document,path);
  recordRecentProject(path,document.name);
  useEditor.getState().setNotice('Project saved.');
  // Manual saves also create a private restore point. Failure cannot undo
  // a successful Save: it only means this optional recovery copy is missing.
  await writeRecoverySnapshot(document,true).catch(error=>
    reportAppEvent('WARN','recovery-after-save',error));
  return true;
}

async function openAssembly(recentPath?:string): Promise<boolean> {
  if (!isTauri()) throw new Error('Opening files requires the EddyCraft desktop application.');
  const path = recentPath??await open({
    title: 'Open EddyCraft circuit',
    multiple: false,
    directory: false,
    filters: [{ name: PROJECT_DIALOG_NAME, extensions: [...PROJECT_EXTENSIONS] }],
  });
  if (typeof path !== 'string') return false;
  const loading=beginLoading('Opening EddyCraft circuit',{priority:25,blocking:true});
  let transferred=false;
  try {
    const contents=await invoke<string>('load_project',{path});
    const value:unknown=JSON.parse(contents);
    if(!isProjectDocument(value))
      throw new Error('Not a supported EddyCraft circuit.');
    if(!value.kicad?.sourcePath)
      throw new Error('This circuit has no KiCad project. EddyCraft requires a linked KiCad source.');
    // Native file completion does not mean that the 3D scene is ready.
    // Show loading *before* the synchronous document hydration begins,
    // then transfer ownership to the shared scene/model coordinator.
    loading.setLabel('Preparing project geometry');
    await allowLoadingPaint();
    useEditor.getState().setDocument(value,path);
    recordRecentProject(path,value.name);
    handOffProjectLoad(useEditor.getState().document,loading);
    transferred=true;
    return true;
  } finally {
    if(!transferred)cancelProjectLoad(loading);
  }
}

/**
 * A native 3-choice dialog protects all document mutations, not just wires.
 * Cancelling the Save file picker must also cancel New/Open/Close.
 * Discard preserves one final recovery snapshot before replacing the document.
 */
async function confirmReplacingModifiedDocument(): Promise<boolean> {
  const state = useEditor.getState();
  if (!isDocumentDirty(state)) return true;
  if (!isTauri()) return window.confirm('Discard changes to this circuit? Saving is only available in the desktop application.');

  const choice = await message(`Save changes to "${state.document.name}" before continuing?`, {
    title: 'Unsaved changes',
    kind: 'warning',
    buttons: { yes: 'Save', no: "Don't Save", cancel: 'Cancel' },
  });
  if (choice === 'Yes' || choice === 'Save') {
    const saved = await saveAssembly();
    return saved && !isDocumentDirty(useEditor.getState());
  }
  if (choice === 'No' || choice === "Don't Save") {
    // The UI calls this Discard, but the recovery file is intentionally retained.
    await writeRecoverySnapshot(useEditor.getState().document);
    return true;
  }
  return false;
}

function Brand() {
  return (
    <div className="brand">
      <div className="brand-icon" aria-hidden="true"><img src="/eddycraft-icon.svg" alt="" /></div>
      <span>EddyCraft</span>
      <span className="brand-version">0.3 beta</span>
    </div>
  );
}


type MenuName = 'File' | 'Edit' | 'View' | 'Help';
const menuNames: MenuName[] = ['File', 'Edit', 'View', 'Help'];
interface MenuItem { title?: string; id?: CommandId; shortcut?: string; separator?: boolean; planned?: boolean; disabled?:boolean }
const menus: Record<MenuName, MenuItem[]> = {
  File: [
    { title: 'New circuit', id: 'new', shortcut: 'Ctrl+N' },
    { title: 'Open…', id: 'open', shortcut: 'Ctrl+O' },
    { title: 'Save', id: 'save', shortcut: 'Ctrl+S' },
    { title: 'Save As…', id: 'save-as', shortcut: 'Ctrl+Shift+S' },
    { separator: true },
    { title: 'Sync KiCad', id: 'refresh-kicad' },
    { title: 'Settings…', id: 'settings' },
    { separator: true },
    { title: 'Resolve missing footprints…', id: 'resolve-footprints' },
    { title: 'Export GLB…', id: 'export-glb', planned: true },
  ],
  Edit: [
    { title: 'Undo', id: 'undo', shortcut: 'Ctrl+Z' },
    { title: 'Redo', id: 'redo', shortcut: 'Ctrl+Y' },
    { separator: true },
    { title: 'Select', id: 'select', shortcut: 'Esc' },
    { title: 'Select all components', id: 'select-all-components', shortcut: 'Ctrl/Cmd+A' },
    { title: 'Select all wires', id: 'select-all-wires' },
    { title: 'Unplace component', id: 'unplace-component', shortcut: 'Delete' },
    { title: 'Delete wire', id: 'delete-wire', shortcut: 'Delete' },
  ],
  View: [
    { title: 'Isometric', id: 'view-isometric' },
    { title: 'Top', id: 'view-top' }, { title: 'Bottom', id: 'view-bottom' },
    { title: 'Front', id: 'view-front' }, { title: 'Left', id: 'view-left' }, { title: 'Right', id: 'view-right' },
    { separator: true },
    { title: 'Show grid', id: 'toggle-grid' },
    { title: 'Circuit browser', id: 'toggle-browser' },
    { title: 'Properties inspector', id: 'toggle-inspector' },
  ],
  Help: [
    { title: 'Controls and shortcuts', id: 'help' },
    { title: 'Documentation', disabled:true },
    { separator: true },
    { title: 'About EddyCraft', id: 'about' },
  ],
};
const toolsGroups: { title: string; actions: RibbonAction[] }[] = [
  { title: 'Tools', actions: allActions.filter(action =>
    ['select','wire','move-component'].includes(action.id)) },
  { title: 'Wiring', actions: allActions.filter(action =>
    ['select-all-wires','finish-wire', 'delete-wire', 'cut-wire', 'pencil-wire', 'strip-wire', 'bridge-wire', 'delete-wire-tool'].includes(action.id)) },
  { title: 'Wire edits', actions: allActions.filter(action =>
    ['edit-wire', 'bend-wire', 'junction'].includes(action.id)) },
  { title: 'Inspect', actions: allActions.filter(action =>
    ['measure', 'highlight-net'].includes(action.id)) },
];
function withoutEmptySeparators(items:MenuItem[]):MenuItem[] {
  const results:MenuItem[]=[];
  for(const item of items) {
    if (item.separator) {
      if (results.length && !results[results.length-1].separator) results.push(item);
    } else results.push(item);
  }
  if (results[results.length-1]?.separator) results.pop();
  return results;
}

function Header({ onCommand, showGrid, browserOpen, inspectorOpen, navigationPreference, navigationInput, startup,
  recents,onOpenRecent,onSeeMore,guideReadOnly }: {
  onCommand: (id: CommandId) => void;
  showGrid: boolean;
  browserOpen: boolean;
  inspectorOpen: boolean;
  navigationPreference: NavigationPreference;
  navigationInput: NavigationInput;
  startup:boolean;recents:readonly RecentProject[];guideReadOnly:boolean;
  onOpenRecent:(path:string)=>void;onSeeMore:()=>void;
}) {
  const name = useEditor(state => state.document.name);
  const nativeMac=isTauri()&&/mac/i.test(navigator.platform);
  const availability=useCommandContext();
  const [opened, setOpened] = useState<MenuName | null>(null);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!opened) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) setOpened(null);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpened(null); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [opened]);
  const checked = (id: CommandId | undefined) => id === 'toggle-grid' ? showGrid :
    id === 'toggle-browser' ? browserOpen :
    id === 'toggle-inspector' ? inspectorOpen :
    id === 'navigation-auto' ? navigationPreference === 'auto' :
    id === 'navigation-mouse' ? navigationPreference === 'mouse' :
    id === 'navigation-trackpad' ? navigationPreference === 'trackpad' : false;
  const visibleItems=(name:MenuName)=>withoutEmptySeparators(
    menus[name].filter(item=>item.separator||(!item.planned && commandAvailable(item.id,availability))),
  );
  return (
    <header className={nativeMac?'app-header app-header-macos':'app-header'}>
      {!nativeMac&&<Brand />}
      {!startup&&!nativeMac&&<span className="header-divider" />}
      {!startup&&!nativeMac&&<nav className="cad-menubar" aria-label="Application menu" ref={ref}>
        {menuNames.map(name => (
          <div className="cad-menu-root" key={name}>
            <button className={opened === name ? 'cad-menu-trigger open' : 'cad-menu-trigger'}
              aria-haspopup="menu" aria-expanded={opened === name}
              onClick={() => setOpened(current => current === name ? null : name)}
              onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setOpened(name); } }}>
              {name}
            </button>
            {opened === name && <div className="cad-menu-dropdown" role="menu" aria-label={name + ' commands'}>
              {name==='File'&&<div className="recent-file-menu" role="group" aria-label="Recent projects">
                <div className="recent-file-heading">OPEN RECENT</div>
                {recents.slice(0,5).map(item=><button className="cad-menu-item" type="button"
                  role="menuitem" title={item.path} key={item.path}
                  onClick={()=>{onOpenRecent(item.path);setOpened(null);}}>
                  <span className="cad-menu-check"></span>
                  <span className="cad-menu-label">{item.name}</span>
                </button>)}
                {!recents.length&&<span className="recent-file-empty">No recent projects</span>}
                <button className="cad-menu-item" type="button" role="menuitem"
                  onClick={()=>{onSeeMore();setOpened(null);}}>
                  <span className="cad-menu-check"></span>
                  <span className="cad-menu-label">See More…</span>
                </button>
                <div className="cad-menu-separator"/>
              </div>}
              {visibleItems(name).map((item, index) => item.separator ? (
                <div className="cad-menu-separator" key={'separator-' + index} role="separator" />
              ) : (
                <button className="cad-menu-item" role="menuitem" key={item.id + '-' + index}
                  disabled={item.disabled || !commandAllowedInBuildGuide(item.id,guideReadOnly)}
                  onClick={() => {
                    if (item.id) onCommand(item.id);
                    setOpened(null);
                  }}>
                  <span className="cad-menu-check">{checked(item.id) ? '✓' : ''}</span>
                  <span className="cad-menu-label">{item.id === 'navigation-auto'
                    ? `Automatic navigation (${navigationInput})` :
                    item.id==='delete-wire'&&(availability.selectedWireIds?.length??0)>1
                      ?'Delete wires':item.title}</span>
                  {item.shortcut && <span className="cad-menu-shortcut">{item.shortcut}</span>}
                </button>
              ))}
            </div>}
          </div>
        ))}
      </nav>}
      <WindowChrome projectName={name} showDocument={!startup} nativeMac={nativeMac} />
    </header>
  );
}
function CommandStrip({ onCommand, guideReadOnly }: { onCommand: (id: CommandId) => void; guideReadOnly:boolean }) {
  const tool = useEditor(state => state.tool);
  const pendingMoveTarget=useEditor(state=>state.pendingMoveTarget);
  const wireCutMode=useEditor(state=>state.wireCutMode);
  const wireVertexMode=useEditor(state=>state.wireVertexMode);
  const wireStripMode=useEditor(state=>state.wireStripMode);
  const wireBridgeMode=useEditor(state=>state.wireBridgeMode);
  const wireDeleteMode=useEditor(state=>state.wireDeleteMode);
  const inWiringMode=useEditor(state=>state.editSession?.kind==='wire');
  const availability=useCommandContext();
  const multipleWiresSelected=(availability.selectedWireIds?.length??0)>1;
  // Keep the original ribbon layout; view commands remain in the top menu.
  const visibleGroups=toolsGroups.map(group=>({
    ...group,actions:group.actions.filter(action=>
      !action.disabled &&
      (!['cut-wire','pencil-wire','strip-wire','bridge-wire','delete-wire-tool'].includes(action.id)||inWiringMode) &&
      (action.id==='select-all-wires'||commandAvailable(action.id,availability))),
  })).filter(group=>group.actions.length>0);
  return (
    <div className="command-strip" role="toolbar" aria-label="CAD tools">

      {visibleGroups.map(group => <div className="command-group" key={group.title} aria-label={group.title}>
        {group.actions.map(({ id, label, icon: Icon, help }) => {
          const unavailable=!commandAvailable(id,availability);
          const active=(id==='select' && tool==='select' && !pendingMoveTarget)
            || (id==='wire' && tool==='wire' && !wireCutMode&&!wireVertexMode&&
              !wireStripMode&&!wireBridgeMode&&!wireDeleteMode)
            || (id==='pencil-wire' && wireVertexMode)
            || (id==='move-component' && (tool==='move'||pendingMoveTarget))
            || (id==='cut-wire' && wireCutMode)
            || (id==='strip-wire' && wireStripMode)
            || (id==='delete-wire-tool' && wireDeleteMode)
            || (id==='bridge-wire' && wireBridgeMode);
          return <button key={id} className={active ? 'command-tool active' : 'command-tool'}
            aria-pressed={active}
            title={id==='delete-wire'&&multipleWiresSelected?'Delete selected wires':help||label}
            disabled={unavailable || !commandAllowedInBuildGuide(id,guideReadOnly)}
            onClick={() => onCommand(id)}><Icon size={16}
              strokeWidth={id==='strip-wire'?1.65:1.75} />
            <span>{id==='delete-wire'&&multipleWiresSelected?'Delete Wires':label}</span></button>;
        })}
        <span className="command-group-caption" aria-hidden="true">{group.title}</span>
      </div>)}
    </div>
  );
}


function TreeToggle({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button className="tree-disclosure" onClick={onClick} title={open ? 'Collapse' : 'Expand'}>
      {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
    </button>
  );
}

function ProjectTree({ showBoard, onToggleBoard, onWireMenu, onComponentMenu,
  onStartComponentDrag, focusComponent, onClose, onAddBoard,onPlaceAll,onNetSelect,onPinLocate,onBoardSelect }: {
  showBoard: boolean;
  onToggleBoard: () => void;
  onAddBoard:()=>void;
  onPlaceAll:()=>void;
  onBoardSelect:(id:string)=>void;
  onNetSelect:(id:string)=>void;
  onPinLocate:(componentId:string,padNumber:string)=>void;
  onWireMenu: (id: string, x: number, y: number) => void;
  onComponentMenu: (id: string, x: number, y: number) => void;
  onStartComponentDrag: (id:string, x:number, y:number, pointerId:number, captureTarget:Element)=>void;
  focusComponent: { id: string; revision: number } | null;
  onClose: () => void;
}) {
  const document = useEditor((state) => state.document);
  const selectedWireId = useEditor((state) => state.selectedWireId);
  const selectedNetId = useEditor(state=>state.selectedNetId);
  const selectedBoardId=useEditor(state=>state.selectedBoardId);
  const boardSelectionActive=useEditor(state=>state.boardSelectionActive);
  const assemblySelected=useEditor(state=>state.assemblySelected);
  const selectWire = useEditor((state) => state.selectWire);
  const selectedComponentId = useEditor((state) => state.selectedComponentId);
  const selectedComponentIds=useEditor(state=>state.selectedComponentIds);
  const selectComponent = useEditor((state) => state.selectComponent);
  const browserScroll = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState({
    boards: true, components: true, nets: true,
  });
  const [expandedNets,setExpandedNets]=useState<Set<string>>(()=>new Set());
  const [expandedWireIds,setExpandedWireIds]=useState<Set<string>>(()=>new Set());
  const [filter, setFilter] = useState('');
  const [flatNets,setFlatNets]=useState(false);
  const [pinFilter,setPinFilter]=useState<'all'|'connected'|'unconnected'|'wires'>('all');
  const selectionOrigin=useEditor(state=>state.selectedComponentOrigin);
  useEffect(() => {
    if (!focusComponent) return;
    setFilter('');
    setExpanded(previous => previous.components ? previous : { ...previous, components: true });
  }, [focusComponent]);
  useEffect(() => {
    // Pin locations may select their parent component for highlighting,
    // but must never scroll the sidebar away from the chosen net pin.
    if(selectionOrigin==='pin')return;
    if (!selectedComponentId || !expanded.components || !browserScroll.current) return;
    const elements = browserScroll.current.querySelectorAll<HTMLElement>('[data-component-id]');
    const selected = Array.from(elements).find(el => el.dataset.componentId === selectedComponentId);
    selected?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selectedComponentId, expanded.components, filter, focusComponent, selectionOrigin]);

  const toggle = (key: keyof typeof expanded) =>
    setExpanded((current) => ({ ...current, [key]: !current[key] }));
  const matches = (value: string) => value.toLowerCase().includes(filter.trim().toLowerCase());
  const placements = document.placements ?? [];
  const boards=assemblyBoards(document);
  const placedIds = new Set(placements.map(placement => placement.componentId));
  const filteredComponents = (document.kicad?.components ?? [])
    .filter(component => matches(`${component.reference} ${component.value} ${component.footprint}`));
  const nets=useMemo(()=>netsForBrowser(document),[document]);
  const filteredNets=nets.filter(item=>
    matches(item.kind==='net'?item.id:'Unassigned')||
    (item.kind==='net'&&matches(displayKiCadNetName(item.id)))||
    item.pins.some(pin=>matches(pin.reference+' '+pin.number))||
    item.wires.some(wire=>matches('Wire '+String(wire.index+1).padStart(3,'0'))));
  const filteredPinEntries=filteredNets.filter(net=>net.kind==='net')
    .flatMap(net=>net.pins.map(pin=>({
      netId:net.id,pin,unconnected:net.unconnectedPins.some(other=>
        other.componentId===pin.componentId&&other.number===pin.number),
    })))
    .filter(entry=>
      (pinFilter==='all'||(pinFilter==='unconnected')===entry.unconnected)&&
      (matches(entry.pin.reference+' '+entry.pin.number)||
        matches(entry.netId)||matches(displayKiCadNetName(entry.netId))));
  const toggleNet=(id:string)=>setExpandedNets(previous=>{
    const next=new Set(previous);
    if(next.has(id))next.delete(id);else next.add(id);
    return next;
  });

  return (
    <aside className="browser-panel" aria-label="Circuit browser">
      <div className="panel-heading">
        <span>CIRCUIT BROWSER</span>
        <button className="tiny-icon" title="Collapse circuit browser" aria-label="Collapse circuit browser" onClick={onClose}><PanelLeftClose size={16} /></button>
      </div>
      <div className="browser-filter"><Search size={13} />
        <input placeholder="Filter browser" value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter circuit browser" />
        {filter && <button title="Clear filter" onClick={() => setFilter('')}><X size={12} /></button>}
      </div>
      <div className="browser-scroll" ref={browserScroll}>
        <div className={assemblySelected?'tree-root selected':'tree-root'}>
          <Box size={15}/><button type="button" className="tree-line-label"
            onClick={()=>useEditor.getState().selectAssembly()} title={document.name}>
            <strong>{document.name}</strong>
          </button>
        </div>
        <div className="tree-section">
          <div className="tree-line depth-1">
            <TreeToggle open={expanded.boards} onClick={() => toggle('boards')} />
            <Layers3 size={15} />
            <button className="tree-line-label" onClick={() => toggle('boards')}>Boards</button>
            <span className="tree-count">{boards.length}</span>
            <button type="button" className="tree-add-board" title="Add board"
              aria-label="Add board" onClick={onAddBoard}><Plus size={14}/></button>
          </div>
          {expanded.boards && boards.map((item)=>matches(item.name+' '+item.definition.label)&&(
            <div key={item.id} className={boardSelectionActive&&selectedBoardId===item.id&&
              !selectedComponentId&&!selectedComponentIds.length&&!selectedWireId
              ? 'tree-line depth-2 selected':'tree-line depth-2'}>
              <span className="tree-indent"/><CircuitBoard size={14}/>
              <button className="tree-line-label" title={item.definition.label}
                onClick={()=>onBoardSelect(item.id)}>{item.name}</button>
              <button className="tree-eye" onClick={onToggleBoard}
                title={showBoard?'Hide boards':'Show boards'} aria-label="Toggle board visibility">
                {showBoard?<Eye size={14}/>:<EyeOff size={14}/>}
              </button>
            </div>
          ))}
        </div>
        {document.kicad && <div className="tree-section">
          <div className="tree-line depth-1">
            <TreeToggle open={expanded.components} onClick={() => toggle('components')} />
            <CircuitBoard size={15} />
            <button className="tree-line-label" onClick={() => toggle('components')}>Components</button>
            <span className="tree-count">{document.kicad.components.length}</span>
            <button type="button" className="tree-place-all" onClick={onPlaceAll}
              title="Place All components" aria-label="Place All components">
              <Grid2X2 size={14}/>
            </button>
          </div>
          {expanded.components && filteredComponents.map(component => {
            const placed=placedIds.has(component.id);
            const placement=document.placements?.find(p=>p.componentId===component.id);
            const owner=boards.find(b=>b.id===(placement?.boardId??boards[0].id))??boards[0];
            const staged=Boolean(placement && isStagedOffBoard(owner.definition,placement));
            return <div className={selectedComponentIds.includes(component.id)
                ? placement?.locked ? 'tree-line depth-2 selected placement-locked'
                  : 'tree-line depth-2 selected'
                : placement?.locked ? 'tree-line depth-2 placement-locked'
                  : 'tree-line depth-2'}
              key={component.id} data-component-id={component.id}
              style={{userSelect:'none',touchAction:'none'}}
              draggable={false}
              onDragStart={event=>event.preventDefault()}
              onPointerDown={event => {
                if(event.ctrlKey||event.metaKey||event.button!==0||placement?.locked)return;
                // Use the same captured native pointer lifecycle as the
                // component and wire gizmos, including trackpad cancellation.
                onStartComponentDrag(component.id,
                  event.clientX,event.clientY,event.pointerId,event.currentTarget);
              }}
              onClick={event => {
                if(event.ctrlKey||event.metaKey)
                  useEditor.getState().toggleComponentSelection(component.id);
                else selectComponent(component.id);
              }}
              onContextMenu={event => {
                event.preventDefault();
                if(!(selectedComponentIds.length>1&&selectedComponentIds.includes(component.id)))
                  selectComponent(component.id);
                onComponentMenu(component.id, event.clientX, event.clientY);
              }}>
              <span className="tree-indent"/>
              {placement?.locked && <button type="button" className="component-lock-icon"
                title="Unlock this component" aria-label={`Unlock ${component.reference}`}
                onPointerDown={event=>event.stopPropagation()}
                onClick={event=>{
                  event.stopPropagation();
                  const state=useEditor.getState();
                  state.selectComponent(component.id);
                  useEditor.getState().setSelectedPlacementLocked(false);
                }}><Lock size={12}/></button>}
              <span className={placed ? staged
                  ? 'component-placement-status staged' : 'component-placement-status placed'
                  : 'component-placement-status'}
                title={staged?'Staged off board':placed?'On board':'Not placed'}
                aria-label={staged?'Staged off board':placed?'On board':'Not placed'}>
                {staged ? <CircleDot size={14}/> :
                  placed ? <CircleCheck size={14}/> : <CircleDashed size={14}/>}
              </span>
              <button className="tree-line-label"
                title={component.footprint || component.value}>
                <strong>{component.reference}</strong> · {component.value || 'No value'}
              </button>
            </div>;
          })}
          {expanded.components && filteredComponents.length === 0 &&
            <div className="tree-message">No matching components</div>}
        </div>}
        <div className="tree-section">
          <div className="tree-line depth-1">
            <TreeToggle open={expanded.nets} onClick={() => toggle('nets')} />
            <GitBranch size={15}/>
            <button className="tree-line-label" onClick={() => toggle('nets')}>Nets</button>
            <span className="tree-count">{nets.length}</span>
            <button type="button" className="tree-disclosure"
              title={flatNets?'Show nested net hierarchy':'Show flat pin list'}
              aria-label={flatNets?'Show nested net hierarchy':'Show flat pin list'}
              disabled={pinFilter==='wires'}
              onClick={()=>setFlatNets(current=>!current)}>
              {flatNets?<ListTree size={15}/>:<List size={15}/>}
            </button>
            <CadSelect ariaLabel="Filter net contents" className="net-pin-filter"
              value={pinFilter}
              onChange={value=>{
                setPinFilter(value as 'all'|'connected'|'unconnected'|'wires');
                if(value==='wires'){
                  setFlatNets(false);
                  setExpanded(previous=>({...previous,nets:true}));
                  setExpandedNets(new Set(nets.filter(net=>net.wires.length).map(net=>net.id)));
                }
              }}
              options={[{value:'all',label:'All'},
                {value:'connected',label:'Connected'},
                {value:'unconnected',label:'Unconnected'},
                {value:'wires',label:'Wires only'}]}/>
          </div>
          {expanded.nets&&flatNets&&filteredPinEntries.map(({netId,pin,unconnected})=>
            <div key={netId+':'+pin.componentId+':'+pin.number}
              className="tree-line depth-2 net-pin">
              <span className="net-swatch" style={{
                backgroundColor:projectNetColor(document,netId)}}/>
              <button className="tree-line-label" type="button"
                onClick={()=>onPinLocate(pin.componentId,pin.number)}>
                <strong>{pin.reference}</strong> · Pin {pin.number}
                <small> · {displayKiCadNetName(netId)}</small>
              </button>
              {unconnected&&<span className="wire-open">OPEN</span>}
            </div>)}
          {expanded.nets&&!flatNets&&filteredNets.filter(net=>
            pinFilter==='all'||net.kind==='net').map(net=>{
            const open=expandedNets.has(net.id);
            const real=net.kind==='net';
            const label=real?displayKiCadNetName(net.id):'Unassigned';
            const unresolved=net.missingLinks>0||net.missingPins>0;
            const status=net.missingLinks>0?net.missingLinks+' OPEN':
              net.missingPins>0?net.missingPins+' MISSING':'OK';
            const summary=net.missingLinks+' missing physical link(s), '+
              net.missingPins+' pin(s) without physical attachment';
            const visibleWires=pinFilter==='unconnected'?[]:net.wires;
            // Show every KiCad pin exactly once: under its physical wire when
            // attached, otherwise directly beneath its named net.
            const wirePinIds=new Set(net.wires.flatMap(wire=>wire.pins.map(pin=>
              pin.componentId+':'+pin.number)));
            const unconnectedIds=new Set(net.unconnectedPins.map(pin=>
              pin.componentId+':'+pin.number));
            const visibleLoosePins=net.pins.filter(pin=>{
              const key=pin.componentId+':'+pin.number;
              if(pinFilter==='wires'||wirePinIds.has(key))return false;
              const unconnected=unconnectedIds.has(key);
              return pinFilter==='all'||(pinFilter==='unconnected')===unconnected;
            });
            if(pinFilter!=='all'&&!visibleWires.length&&
              !visibleLoosePins.length)return null;
            return <Fragment key={net.id}>
              <div className={selectedNetId===net.id
                ?'tree-line depth-2 net-entry selected':'tree-line depth-2 net-entry'}>
                <TreeToggle open={open} onClick={()=>toggleNet(net.id)}/>
                <span className="net-swatch" style={{
                  backgroundColor:projectNetColor(document,real?net.id:null)}}/>
                <button type="button" className="tree-line-label" title={label}
                  onClick={()=>real?onNetSelect(net.id):toggleNet(net.id)}>{label}</button>
                <span className="net-pin-count"
                  title={real?net.pins.length+' pin(s)':net.wires.length+' wire(s)'}>
                  {real?net.pins.length:net.wires.length}
                </span>
                {real&&<span className={unresolved?'net-status incomplete':'net-status complete'}
                  title={summary}>{status}</span>}
              </div>
              {open&&visibleWires.map(wire=>{
                const expandedWire=expandedWireIds.has(wire.id);
                const member=document.wires.find(item=>item.id===wire.id);
                return <Fragment key={wire.id}>
                  <div className={selectedWireId===wire.id
                    ?'tree-line depth-3 wire-entry selected':'tree-line depth-3 wire-entry'}
                    onContextMenu={event=>{
                      event.preventDefault();
                      selectWire(wire.id);
                      onWireMenu(wire.id,event.clientX,event.clientY);
                    }}>
                    {pinFilter!=='wires'&&wire.pins.length>0?
                      <TreeToggle open={expandedWire} onClick={()=>
                        setExpandedWireIds(previous=>{
                          const next=new Set(previous);
                          if(next.has(wire.id))next.delete(wire.id);else next.add(wire.id);
                          return next;
                        })}/>:
                      <span className="tree-indent"/>}
                    <Cable size={13}/>
                    <button className="tree-line-label" title={wire.id}
                      onClick={()=>selectWire(wire.id)}>
                      Wire {String(wire.index+1).padStart(3,'0')}
                    </button>
                    <span className="wire-open">{member&&wireEndIsSoldered(document,wire.id)
                      ?'CONNECTED':'OPEN'}</span>
                  </div>
                  {pinFilter!=='wires'&&expandedWire&&wire.pins.map(pin=><div
                    key={wire.id+':'+pin.componentId+':'+pin.number}
                    className="tree-line depth-4 net-pin" style={{paddingLeft:72}}>
                    <span className="net-pin-dot"/>
                    <button type="button" className="tree-line-label"
                      onClick={()=>onPinLocate(pin.componentId,pin.number)}>
                      <strong>{pin.reference}</strong> · Pin {pin.number}
                    </button>
                  </div>)}
                </Fragment>;
              })}
              {open&&real&&visibleLoosePins.map(pin=>{
                const unconnected=unconnectedIds.has(pin.componentId+':'+pin.number);
                return <div key={net.id+':'+pin.componentId+':'+pin.number}
                  className="tree-line depth-3 net-pin" style={{paddingLeft:52}}>
                  <span className={unconnected?'net-pin-dot missing':'net-pin-dot'}/>
                  <button type="button" className="tree-line-label"
                    onClick={()=>onPinLocate(pin.componentId,pin.number)}>
                    <strong>{pin.reference}</strong> · Pin {pin.number}
                    {unconnected&&<small> (Unconnected)</small>}
                  </button>
                </div>;
              })}
            </Fragment>;
          })}
          {expanded.nets&&((flatNets&&filteredPinEntries.length===0)||
            (!flatNets&&filteredNets.length===0))&&
            <div className="tree-message">
              {pinFilter==='wires'?'No matching wires':
                nets.length?'No matching nets or pins':'No electrical connections or wires'}
            </div>}

        </div>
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

function BoardNameEditor({id,name}:{id:string;name:string}){
  const rename=useEditor(state=>state.renameBoard);
  const [value,setValue]=useState(name);
  useEffect(()=>setValue(name),[name,id]);
  return <form className="project-name-form" onSubmit={e=>{
    e.preventDefault();rename(id,value);
    (e.currentTarget.querySelector('input') as HTMLInputElement|null)?.blur();
  }}>
    <input aria-label="Board name" maxLength={96} value={value}
      onChange={e=>setValue(e.target.value)}
      onBlur={()=>{if(value.trim())rename(id,value);else setValue(name);}}/>
    <button type="submit" title="Apply board name"><Check size={14}/></button>
  </form>;
}
function Inspector({onChangeBoard,onRotateBoard,onCollapse}:{
  onChangeBoard:(boardId:string)=>void;
  onRotateBoard:(boardId:string)=>void;
  onCollapse:()=>void;
}) {
  const document = useEditor((state) => state.document);
  const selectedWireId = useEditor((state) => state.selectedWireId);
  const selectedWireIds=useEditor(state=>state.selectedWireIds);
  const selectedNetId = useEditor(state=>state.selectedNetId);
  const setNetColor = useEditor(state=>state.setNetColor);
  const setNetColorLocked=useEditor(state=>state.setNetColorLocked);
  const [customNetSwatches,setCustomNetSwatches]=useState(loadCustomNetSwatches);
  const appendNetSwatch=(hex:string)=>{
    const colour=hex.toLowerCase();
    setCustomNetSwatches(previous=>{
      const next=[...new Set([...previous,colour])].slice(-32);
      saveCustomNetSwatches(next);
      return next;
    });
  };
  const selectedHole = useEditor((state) => state.selectedHole);
  const selectedComponentId = useEditor((state) => state.selectedComponentId);
  const selectedBoardId = useEditor((state) => state.selectedBoardId);
  const boardSelectionActive=useEditor(state=>state.boardSelectionActive);
  const assignComponentBoard=useEditor(state=>state.assignComponentBoard);
  const wire = document.wires.find((item) => item.id === selectedWireId);
  const wireNumber=wire&&!wire.solderBridgeStart?
    document.wires.filter(item=>!item.solderBridgeStart).findIndex(item=>item.id===wire.id)+1:0;
  const selectedSegmentIndex=useEditor(state=>state.selectedWireSegmentIndex);
  const wireSelectionCount=!selectedWireId&&!selectedNetId&&!selectedComponentId&&
    !selectedHole&&!boardSelectionActive
    ?selectedWireIds.filter(id=>document.wires.some(w=>w.id===id)).length:0;
  const netDetails=useMemo(()=>netsForBrowser(document).find(net=>net.id===selectedNetId),[document,selectedNetId]);
  const electrical=useMemo(()=>electricalForProject(document),[document]);
  const netPhysicalWires=selectedNetId?document.wires.filter(w=>electrical.wireNets[w.id]===selectedNetId).length:0;
  const netFaults=selectedNetId?electrical.faults.filter(f=>f.code==='short'&&f.message.includes(selectedNetId)).length:0;
  const component = document.kicad?.components.find(item => item.id === selectedComponentId);
  const placement = document.placements?.find(item => item.componentId === selectedComponentId);
  const boards=assemblyBoards(document);
  const activeBoard=boards.find(item=>item.id===selectedBoardId)??boards[0];
  const board = activeBoard.definition;
  const holeBoard=boards.find(item=>item.id===(selectedHole?.boardId??boards[0].id))??boards[0];
  const holeCoordinates = selectedHole &&
    selectedHole.column>=0 && selectedHole.column<holeBoard.definition.columns &&
    selectedHole.row>=0 && selectedHole.row<holeBoard.definition.rows
      ? boardHoleWorld(holeBoard,selectedHole) : null;
  const end = wire?.points[wire.points.length - 1];

  return (
    <aside className="inspector-panel" aria-label="Properties inspector">
      <div className="panel-heading">
        <span>PROPERTIES</span>
        <button type="button" className="tiny-icon" title="Collapse properties"
          aria-label="Collapse properties inspector" onClick={onCollapse}>
          <PanelRightClose size={16}/>
        </button>
      </div>
      <div className="inspector-scroll">
        <div className="inspector-selection">
          {component ? <Box size={19} /> : wire||wireSelectionCount ? <Cable size={19} /> : netDetails?<GitBranch size={19}/>: selectedHole ? <Grid2X2 size={19} /> : boardSelectionActive?<CircuitBoard size={19}/>:<Box size={19}/>}
          <div>
            <strong>{component ? `${component.reference} · ${component.value}` :
              wire ? wire.solderBridgeStart?'Solder bridge':
                `Wire ${String(wireNumber).padStart(3,'0')}${selectedSegmentIndex!==null?':'+(selectedSegmentIndex+1):''}` :
              wireSelectionCount ? wireSelectionCount+' wire'+(wireSelectionCount===1?'':'s')+' selected' :
              netDetails ? displayKiCadNetName(netDetails.id) : selectedHole ? `Hole ${selectedHole.column + 1}, ${selectedHole.row + 1}` : boardSelectionActive?activeBoard.name:document.name}</strong>
            <small>{component ? 'KiCad component' : wire?.solderBridgeStart?'Solder bridge':
              wire||wireSelectionCount ? 'Physical wire selection' :
              netDetails?'KiCad electrical net': selectedHole ? 'Board hole' : boardSelectionActive?'Perfboard instance':'Circuit'}</small>
          </div>
        </div>
        {component ? (
          <>
            <PropertySection title="KiCad component">
              <PropertyRow label="Reference" value={component.reference} mono />
              <PropertyRow label="Value" value={component.value || 'Unspecified'} />
              <PropertyRow label="Footprint" value={component.footprint || 'Unassigned'} />
              <PropertyRow label="Symbol" value={component.libraryId || 'Unspecified'} />
              <PropertyRow label="Sheet instance" value={component.sheetPath} mono />
              <label className="inspector-board-choice">
                Board assignment
                <CadSelect ariaLabel="Component board assignment"
                  value={placement?.boardId??document.componentBoardAssignments?.[component.id]??boards[0].id}
                  disabled={Boolean(placement)}
                  onChange={value=>assignComponentBoard(component.id,value)}
                  options={boards.map((item)=>({
                    value:item.id,label:`${item.name} · ${item.definition.label}`,
                  }))}/>
              </label>

            </PropertySection>
            {placement && <PropertySection title="Physical placement">
              {placement.freePositionMm
                ? <PropertyRow label="Free position" value={`X ${formatMm(placement.freePositionMm[0])} · Y ${formatMm(placement.freePositionMm[1])} mm`} mono />
                : <PropertyRow label="Anchor hole" value={`C${placement.anchorHole.column + 1} · R${placement.anchorHole.row + 1}`} mono />}
              <PropertyRow label="Rotation" value={`${(placement.rotationDeg ??
                  placement.rotationQuarterTurns*90).toFixed(1)}°`} mono />
              <PropertyRow label="Side" value={placement.side} />
              <PropertyRow label="Placement" value={placement.locked?'Locked':'Unlocked'} />
            </PropertySection>}
            <PropertySection title="Pin connections">
              {Object.entries(component.pins).length
                ? Object.entries(component.pins).map(([pin, net]) =>
                  <PropertyRow key={pin} label={`Pin ${pin}`} value={isRoutableKiCadNet(net)?displayKiCadNetName(net):'No connect (NC)'} />)
                : <p className="property-note">No connected pins in the netlist.</p>}
            </PropertySection>
          </>
        ) : wire ? (
          <>
            <PropertySection title="General">
              <div className="property-row">
                <span>Net</span>
                <div className="property-net-value">
                  {electrical.wireNets[wire.id]
                    ?<>
                      <span className="net-swatch" aria-hidden="true"
                        style={{backgroundColor:projectNetColor(document,electrical.wireNets[wire.id])}}/>
                      <span className="property-net-name"
                        title={displayKiCadNetName(electrical.wireNets[wire.id]!)}>
                        {displayKiCadNetName(electrical.wireNets[wire.id]!)}
                      </span>
                      <button className="property-net-open" type="button"
                        aria-label="View net properties" title="View net properties"
                        onClick={()=>useEditor.getState().selectNet(electrical.wireNets[wire.id]!)}>
                        <Search size={14}/>
                      </button>
                    </>
                    :<span className="property-net-name">Unassigned</span>}
                </div>
              </div>
              <PropertyRow label="Diameter" value={`${formatMm(wire.diameterMm ?? DEFAULT_WIRE_DIAMETER)} mm`} mono />
              <PropertyRow label="Status" value={wireEndIsSoldered(document,wire.id)?"Soldered endpoint":"Open endpoint"} />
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
              <PropertyRow label="Start" value={wire.start.face==='bottom'
                ?'Underside drilled hole':'Top drilled hole'} />
              <PropertyRow label="End" value={wire.end.kind==='connected'
                ?'Connected to '+wire.end.anchor.boardId+
                  ', C'+(wire.end.anchor.hole.column+1)+', R'+(wire.end.anchor.hole.row+1)
                :'Open'} />
            </PropertySection>
            <ElectricalInspector wireId={wire.id}/>
          </>
        ) : wireSelectionCount ? (
          <PropertySection title="Wire selection">
            <PropertyRow label="Selected wires" value={String(wireSelectionCount)} mono/>
            <PropertyRow label="Total length" value={formatMm(document.wires
              .filter(item=>selectedWireIds.includes(item.id))
              .reduce((sum,item)=>sum+wireLength(item),0))+' mm'} mono/>
            <div className="inspector-board-actions">
              <button type="button" className="inspector-change-board"
                onClick={()=>useEditor.getState().deleteSelectedWires()}>
                Delete selected wires
              </button>
            </div>
          </PropertySection>
        ) : netDetails ? (
          <>
            <PropertySection title="Electrical net">
              <PropertyRow label="Name" value={displayKiCadNetName(netDetails.id)} mono/>
              <div className="net-color-heading"><span>Wire colour</span>
                <button type="button" className="net-color-lock"
                  aria-pressed={Boolean(document.netColorLocks?.[netDetails.id])}
                  title={document.netColorLocks?.[netDetails.id]?'Release reserved colour':'Reserve this colour for this net only'}
                  onClick={()=>{
                    setNetColorLocked(netDetails.id,!document.netColorLocks?.[netDetails.id]);
                  }}><Lock size={12}/>{document.netColorLocks?.[netDetails.id]?'Unlock Color':'Lock Color'}</button>
              </div>
              <div className="net-color-palette" role="group" aria-label="Primary insulation colour">
                {[...NET_COLOR_SWATCHES,...customNetSwatches.map(hex=>({name:'Custom '+hex,hex,darkText:false}))].map(swatch=>
                  <button key={'primary-'+swatch.name} type="button"
                    className="net-color-option"
                    data-reserved={Boolean(reservedColourOwner(document,swatch.hex,netDetails.id))}
                    style={{backgroundColor:swatch.hex,color:swatch.darkText?'#25313f':'#ffffff'}}
                    title={reservedColourOwner(document,swatch.hex,netDetails.id)
                      ?'Locked by '+reservedColourOwner(document,swatch.hex,netDetails.id)
                      :swatch.name}
                    aria-label={reservedColourOwner(document,swatch.hex,netDetails.id)
                      ?swatch.name+' reserved by '+reservedColourOwner(document,swatch.hex,netDetails.id)
                      :'Primary '+swatch.name}
                    aria-disabled={Boolean(reservedColourOwner(document,swatch.hex,netDetails.id))}
                    aria-pressed={document.netColors?.[netDetails.id]===swatch.hex}
                    onClick={()=>{
                      if(reservedColourOwner(document,swatch.hex,netDetails.id))return;
                      setNetColor(netDetails.id,swatch.hex);
                    }}>
                    {reservedColourOwner(document,swatch.hex,netDetails.id)
                      ?<Lock className="net-color-reserved-lock" size={15}
                        fill="#ef202d" stroke="#141414" strokeWidth={2.3} aria-hidden="true"/>
                      :document.netColors?.[netDetails.id]===swatch.hex
                        ?<Check size={14} strokeWidth={3}/>:null}
                  </button>)}
                <label className="net-color-option net-color-add" title="Add custom primary colour">
                  <Plus size={16}/>
                  <input type="color" aria-label="Pick custom primary colour"
                    onChange={event=>{
                      appendNetSwatch(event.target.value);
                      setNetColor(netDetails.id,event.target.value);
                    }}/>
                </label>
                <button type="button" className="net-color-option net-color-auto"
                  style={{backgroundColor:electricalNetColor(netDetails.id)}}
                  title="Automatic net colour" aria-label="Automatic net colour"
                  aria-pressed={!document.netColors?.[netDetails.id]}
                  onClick={()=>setNetColor(netDetails.id,null)}><RotateCcw size={13}/></button>
              </div>
            </PropertySection>
            <PropertySection title="Connectivity">
              <PropertyRow label="KiCad pins" value={String(netDetails.pins.length)} mono/>
              <PropertyRow label="Physical pads mapped"
                value={String(netDetails.pins.length-netDetails.missingPins)} mono/>
              <PropertyRow label="Unmapped pads" value={String(netDetails.missingPins)} mono/>
              <PropertyRow label="Missing physical links" value={String(netDetails.missingLinks)} mono/>
              <PropertyRow label="Connected wires" value={String(netPhysicalWires)} mono/>
              <PropertyRow label="Short circuit warnings" value={String(netFaults)} mono/>
            </PropertySection>
            <PropertySection title="Source pins">
              {netDetails.pins.map(pin=><div className="net-inspector-pin"
                key={pin.componentId+':'+pin.number}>
                <span>{pin.reference} · {pin.number}</span>
                <span className={pin.physical?'resolved':'unresolved'}>
                  {pin.physical?'Pad mapped':'Pad unmapped'}</span>
              </div>)}
            </PropertySection>
          </>
        ) : selectedHole && holeCoordinates ? (
          <>
            <PropertySection title="Hole">
              <PropertyRow label="Column" value={String(selectedHole.column + 1)} mono />
              <PropertyRow label="Row" value={String(selectedHole.row + 1)} mono />
              <PropertyRow label="Board" value={holeBoard.name} />
              <PropertyRow label="Pitch" value={`${formatMm(holeBoard.definition.pitchMm)} mm`} mono />
              <PropertyRow label="Drill Ø" value={`${formatMm(holeBoard.definition.holeRadiusMm * 2)} mm`} mono />
            </PropertySection>
            <PropertySection title="World coordinates">
              <PropertyRow label="X" value={`${formatMm(holeCoordinates[0])} mm`} mono />
              <PropertyRow label="Y" value={`${formatMm(holeCoordinates[2])} mm`} mono />
              <PropertyRow label="Z" value={`${formatMm(holeCoordinates[1])} mm`} mono />
            </PropertySection>

          </>
        ) : boardSelectionActive ? (
          <>
            <PropertySection title="Board">
              <div className="property-control-label">Board name</div>
              <BoardNameEditor id={activeBoard.id} name={activeBoard.name}/>
              <PropertyRow label="Board type" value={board.label}/>
            </PropertySection>
            <PropertySection title="Board geometry">
              <div className="inspector-board-actions">
                <button type="button" className="inspector-change-board" onClick={()=>onChangeBoard(activeBoard.id)}>Change type…</button>
                <button type="button" className="inspector-change-board" onClick={()=>onRotateBoard(activeBoard.id)}>Rotate 90°</button>
              </div>
              <PropertyRow label="Rotation" value={`${activeBoard.rotationQuarterTurns*90}°`} mono />
              <PropertyRow label="Columns" value={String(board.columns)} mono />
              <PropertyRow label="Rows" value={String(board.rows)} mono />
              <PropertyRow label="Hole pitch" value={`${formatMm(board.pitchMm)} mm`} mono />
              <PropertyRow label="Width" value={`${formatMm((board.columns + 1) * board.pitchMm)} mm`} mono />
              <PropertyRow label="Depth" value={`${formatMm((board.rows + 1) * board.pitchMm)} mm`} mono />
              <PropertyRow label="Thickness" value={`${formatMm(board.thicknessMm)} mm`} mono />
            </PropertySection>
          </>
        ) : (
          <PropertySection title="Circuit">
            <div className="property-control-label">Circuit name</div>
            <ProjectNameEditor name={document.name}/>
            <PropertyRow label="Boards" value={String(boards.length)}/>
            <PropertyRow label="KiCad source" value={document.kicad?.sourcePath??'Not linked'} mono/>
          </PropertySection>
        )}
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



function Shortcuts({onAction,position}:{
  onAction:(id:string)=>void;position:{x:number;y:number};
}){
  const state=useEditor();
  if(!state.shortcutOpen)return null;
  const ids=state.selectedComponentIds;
  const placements=state.document.placements??[];
  const single=ids.length===1?placements.find(p=>p.componentId===ids[0]):undefined;
  const selectedPlacements=placements.filter(p=>ids.includes(p.componentId));
  const sides=selectedPlacements.map(p=>p.side);
  const side=selectedPlacements.length===ids.length && sides.length
    ? sides.every(s=>s==='top')?'top':sides.every(s=>s==='bottom')?'bottom':'mixed'
    : undefined;
  const target=selectionTarget(state);
  const selection:ActionContext['selection']=
    target.kind==='components'?(target.ids.length>1?'components':'component'):
    target.kind==='net'?'none':target.kind;
  const actions=contextActions({
    mode:modeFromSession(state.editSession),selection,
    placed:single!==undefined,locked:Boolean(single?.locked),
    movable:canMoveSelection(ids,placements),side,
    linked:Boolean(state.document.kicad),
  });
  const x=Math.max(8,Math.min(position.x,window.innerWidth-270));
  const y=Math.max(8,Math.min(position.y,window.innerHeight-300));
  return <>
    <div className="shortcut-scrim"
      onPointerDown={()=>state.setShortcutOpen(false)}/>
    <div className="shortcut-bar" role="menu" aria-label="Contextual S actions"
      style={{left:x,top:y}}>
      <div className="shortcut-key">S · Actions</div>
      {actions.map(action=><Fragment key={action.id}>
        {action.separatorBefore && <div className="shortcut-divider" role="separator"/>}
        <button type="button" role="menuitem"
          onClick={()=>{onAction(action.id);state.setShortcutOpen(false);}}>
          {action.label}
        </button>
      </Fragment>)}
      {!actions.length&&<span className="shortcut-empty">No actions available</span>}
    </div>
  </>;
}

function CommandPalette({ query, onQuery, onClose, onCommand }: {
  query: string; onQuery: (query: string) => void;
  onClose: () => void;
  onCommand: (command: CommandId) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const availability=useCommandContext();
  useEffect(() => { input.current?.focus(); }, []);
  const items = allActions.filter((action) =>
    !action.disabled && commandAvailable(action.id,availability)
    && `${action.label} ${action.id}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="palette-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div className="command-palette" role="dialog" aria-label="Search EddyCraft commands" aria-modal="true">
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
        <div className="palette-footer"><Command size={13} /> EddyCraft commands · Planned tools are excluded</div>
      </div>
    </div>
  );
}

function ContextMenu({ menu, onClose, onCommand }: {
  menu: { id: string; x: number; y: number };
  onClose: () => void;
  onCommand: (command: CommandId) => void;
}) {
  const select = useEditor((state) => state.selectWire);
  const isBridge = useEditor(state=>Boolean(
    state.document.wires.find(wire=>wire.id===menu.id)?.solderBridgeStart));
  const noun = isBridge ? 'solder bridge' : 'wire';
  return (
    <div className="context-scrim" onClick={onClose} onContextMenu={(event) => { event.preventDefault(); onClose(); }}>
      <div className="context-menu" role="menu"
        style={{ left: Math.max(8, Math.min(menu.x, window.innerWidth - 200)), top: Math.max(8, Math.min(menu.y, window.innerHeight - 150)) }}
        onClick={(event) => event.stopPropagation()}>
        <button onClick={() => { select(menu.id); onClose(); }}><MousePointer2 size={15} /> Select {noun}</button>
        <div className="context-divider" />
        <button className="danger" onClick={() => { select(menu.id); onCommand('delete-wire'); onClose(); }}><Trash2 size={15} /> Delete {noun}</button>
      </div>
    </div>
  );
}

function BuildGuideCheckbox({checked, onChange, 'aria-label': ariaLabel}: {
  checked: boolean;
  onChange: React.ChangeEventHandler<HTMLInputElement>;
  'aria-label'?: string;
}) {
  return <span className="build-guide-checkbox">
    <input type="checkbox" checked={checked} onChange={onChange} aria-label={ariaLabel}/>
    <span className="build-guide-checkbox-mark" aria-hidden="true"><Check size={12} strokeWidth={2.5}/></span>
  </span>;
}

const BUILD_GUIDE_TOUR_SEEN_KEY = 'protobo.build-guide.tour-seen';

const buildGuideTour = [
  {anchor: '.build-guide-task-list', side: 'right', title: 'Choose a task on the left',
    detail: 'The left panel lists components to place and connections to build. Select a task to see its instructions.'},
  {anchor: '.build-guide-pinned', side: 'right', title: 'Review the Sanity Check',
    detail: 'Go through the findings before building. If you relied on autorouting, they can flag routes that work electrically but could be easier to assemble by hand.'},
  {anchor: '.build-guide-details', side: 'left', title: 'Follow the substeps on the right',
    detail: 'Select a substep to see its animation and details. Check it off when you finish the work on your board.'},
  {anchor: '.build-guide-playback', side: 'above', title: 'Control the preview',
    detail: 'Play, replay or scrub through the current substep. Use the arrows to move through the guide.'},
] as const;

function BuildGuideTour({step, onStep, onFinish}: {
  step: number;
  onStep: (step: number) => void;
  onFinish: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLElement>(null);
  const [bounds, setBounds] = useState<DOMRect>();
  const [cardSize, setCardSize] = useState({width: 340, height: 220});
  const item = buildGuideTour[step];
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  useEffect(() => {
    const target = dialog.current?.closest('.work-area')?.querySelector(item.anchor);
    const panel = card.current;
    const measure = () => {
      setBounds(target?.getBoundingClientRect());
      if (panel) setCardSize({width:panel.offsetWidth,height:panel.offsetHeight});
    };
    const observer = new ResizeObserver(measure);
    if (target) observer.observe(target);
    if (panel) observer.observe(panel);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [item]);
  const centeredX = bounds ? bounds.left + (bounds.width-cardSize.width)/2 : (window.innerWidth-cardSize.width)/2;
  const x = bounds && item.side==='right' ? bounds.right+16 :
    bounds && item.side==='left' ? bounds.left-cardSize.width-16 : centeredX;
  const y = bounds && item.side==='above' ? bounds.top-cardSize.height-16 :
    bounds ? bounds.top+16 : (window.innerHeight-cardSize.height)/2;
  return <dialog ref={dialog} className="build-guide-tour" aria-labelledby="build-guide-tour-title"
    onCancel={event=>{event.preventDefault();onFinish();}}>
    {bounds && <div className="build-guide-tour-spotlight" aria-hidden="true"
      style={{left:bounds.left,top:bounds.top,width:bounds.width,height:bounds.height}}/>}
    <section ref={card} className="build-guide-intro build-guide-tour-card" style={{
      left:Math.max(12,Math.min(x,window.innerWidth-cardSize.width-12)),
      top:Math.max(12,Math.min(y,window.innerHeight-cardSize.height-12)),
    }}>
      <span className="build-guide-tour-progress">Step {step+1} of {buildGuideTour.length}</span>
      <h2 id="build-guide-tour-title">{item.title}</h2>
      <p>{item.detail}</p>
      <div className="build-guide-intro-actions">
        <button className="secondary-action" type="button" onClick={onFinish}>Skip tour</button>
        {step>0 && <button className="secondary-action" type="button" onClick={()=>onStep(step-1)}>Back</button>}
        <button className="primary-action" type="button"
          onClick={()=>step+1===buildGuideTour.length ? onFinish() : onStep(step+1)}>
          {step+1===buildGuideTour.length ? 'Open Sanity Check' : 'Next'}
        </button>
      </div>
    </section>
  </dialog>;
}

const setCameraFacingSide=useCameraFacingSide.getState().setSide;

function CameraFacingSideLabel() {
  const side=useCameraFacingSide(state=>state.side);
  return <>{side==='solder'?'Solder Side':'Component Side'}</>;
}

export function App() {
  // A hidden native WebView may throttle requestAnimationFrame indefinitely.
  // Signal readiness after the React commit, with a brief timer fallback so
  // the splash never depends on animation frames from an invisible window.
  useEffect(()=>{
    if(!isTauri())return;
    let sent=false;
    const show=()=>{
      if(sent)return;
      sent=true;
      void invoke('show_main_window').catch(error=>
        reportAppEvent('WARN','splash-ready',error));
    };
    let second=0;
    const first=requestAnimationFrame(()=>{
      second=requestAnimationFrame(show);
    });
    const fallback=window.setTimeout(show,350);
    return()=>{
      window.clearTimeout(fallback);
      cancelAnimationFrame(first);
      if(second)cancelAnimationFrame(second);
    };
  },[]);

  const lastPointer=useRef({x:window.innerWidth/2,y:window.innerHeight/2});
  const [shortcutPosition,setShortcutPosition]=useState(lastPointer.current);
  useEffect(()=>{
    const onPointer=(event:PointerEvent)=>{
      lastPointer.current={x:event.clientX,y:event.clientY};
    };
    window.addEventListener('pointermove',onPointer,{passive:true});
    return ()=>window.removeEventListener('pointermove',onPointer);
  },[]);
  const [startupOpen,setStartupOpen]=useState(true);
  const [startupBusy,setStartupBusy]=useState(false);
  const [startupError,setStartupError]=useState<string|null>(null);
  const [recoveries,setRecoveries]=useState<RecoveryEntry[]>([]);
  const [recentProjects,setRecentProjects]=useState(loadRecentProjects);
  const [recentProjectsOpen,setRecentProjectsOpen]=useState(false);
  useEffect(()=>{
    const update=()=>setRecentProjects(loadRecentProjects());
    window.addEventListener('eddycraft:recent-projects-changed',update);
    return ()=>window.removeEventListener('eddycraft:recent-projects-changed',update);
  },[]);
  useEffect(()=>{
    if(!isTauri()||!startupOpen)return;
    let active=true;
    void listRecoverySnapshots()
      .then(entries=>{if(active)setRecoveries(entries);})
      .catch(error=>reportAppEvent('WARN','recovery-list',error));
    return ()=>{active=false;};
  },[startupOpen]);
  const [browserOpen, setBrowserOpen] = useState(() => window.innerWidth >= 780);
  const [inspectorOpen, setInspectorOpen] = useState(() => window.innerWidth >= 1150);
  const [reroutePrompt,setReroutePrompt]=useState(false);
  const [managerTab, setManagerTab] = useState<ManagerTab>('circuit');
  const switchManager = useCallback((next:ManagerTab) => {
    setManagerTab(next);
    setBrowserOpen(true);
    setInspectorOpen(true);
  }, []);
  const [browserWidth, setBrowserWidth] = useState(265);
  const [inspectorWidth, setInspectorWidth] = useState(276);
  const [assemblyView,setAssemblyView]=useState(()=>
    loadAssemblyViewSettings(key=>window.localStorage.getItem(key)));
  const [cameraViewSide,setCameraViewSide]=useState<CameraViewSide>('component');
  const showBoard=assemblyView.visibility.board;
  const showGrid=assemblyView.visibility.grid;
  useEffect(()=>{
    saveAssemblyViewSettings(assemblyView,
      (key,value)=>window.localStorage.setItem(key,value));
  },[assemblyView]);
  const toggleLayer=useCallback((layer:AssemblyLayer)=>{
    // Hiding an actively manipulated object also ends its pointer gesture,
    // otherwise orbit could remain locked when its handles unmount.
    if(layer==='components' && assemblyView.visibility.components)
      useEditor.getState().cancelPlacementGesture();
    if(layer==='wires' && assemblyView.visibility.wires)
      useEditor.getState().setWireHandleDragging(false);
    setAssemblyView(view=>toggleAssemblyLayer(view,layer));
  },[assemblyView.visibility.components,assemblyView.visibility.wires]);
  const setDisplayStyle=useCallback((style:AssemblyDisplayStyle)=>{
    setAssemblyView(view=>({...view,style}));
  },[]);
  const [navigationPreference, setNavigationPreference] = useState<NavigationPreference>(() =>
    loadNavigationPreference(key => window.localStorage.getItem(key)));
  const [pointingDevices, setPointingDevices] = useState<PointingDevices | null>(null);
  useEffect(() => {
    storeNavigationPreference(navigationPreference,
      (key, value) => window.localStorage.setItem(key, value));
  }, [navigationPreference]);
  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    let pending = false;
    const refreshDevices = () => {
      if (pending) return;
      pending = true;
      void invoke<PointingDevices>('detect_pointing_devices')
        .then(devices => { if (live) setPointingDevices(devices); })
        .catch(error => reportAppEvent('WARN', 'native-input-detection', error))
        .finally(() => { pending = false; });
    };
    refreshDevices();
    // A mouse may be attached or disconnected while EddyCraft is open.
    // Refresh when the app regains focus without continuous HID polling.
    window.addEventListener('focus', refreshDevices);
    return () => {
      live = false;
      window.removeEventListener('focus', refreshDevices);
    };
  }, []);
  const navigationInput = resolveNavigationInput(
    navigationPreference, pointingDevices, navigator.platform || navigator.userAgent,
  );
  const [cameraCommand, setCameraCommand] = useState<CameraCommand>({ preset: 'isometric', revision: 0 });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [contextMenu, setContextMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [componentMenu, setComponentMenu] = useState<ComponentMenuTarget | null>(null);
  const [pendingUnplaceId,setPendingUnplaceId]=useState<string|null>(null);
  const [pendingBulkUnplaceIds,setPendingBulkUnplaceIds]=useState<string[]>([]);
  // In-memory only: the confirmation returns on the next app session.
  const [skipUnplaceConfirmation,setSkipUnplaceConfirmation]=useState(false);
  const removePlacement=useCallback((id:string)=>{
    useEditor.getState().unplaceComponents([id]);
  },[]);
  const unplaceDecision=useCallback(()=>{
    const state=useEditor.getState();
    const decision=decideEditorCommand({
      mode:modeFromSession(state.editSession),
      dragging:Boolean(state.placementGesture||state.wireHandleDragging),
    },'unplace');
    if(decision.kind==='reject'){
      state.setNotice(decision.reason);return false;
    }
    return true;
  },[]);
  const requestUnplace=useCallback((id:string)=>{
    if(!unplaceDecision())return;
    if(skipUnplaceConfirmation)removePlacement(id);
    else setPendingUnplaceId(id);
  },[skipUnplaceConfirmation,removePlacement,unplaceDecision]);
  const requestBulkUnplace=useCallback(()=>{
    const state=useEditor.getState();
    const removable=new Set((state.document.placements??[])
      .filter(p=>!p.locked).map(p=>p.componentId));
    const ids=state.selectedComponentIds.filter(id=>removable.has(id));
    if(!ids.length){
      state.setNotice('No unlocked selected components are placed on a board.');
      return;
    }
    if(!unplaceDecision())return;
    if(skipUnplaceConfirmation)state.unplaceComponents(ids);
    else setPendingBulkUnplaceIds(ids);
  },[skipUnplaceConfirmation,unplaceDecision]);
  const [boardLibraryOpen,setBoardLibraryOpen]=useState(false);
  const [boardLibraryTargetId,setBoardLibraryTargetId]=useState<string|null>(null);
  const [placeAllOpen,setPlaceAllOpen]=useState(false);
  const openPlaceAll=useCallback(()=>{
    if(useEditor.getState().prepareEditorCommand('place-all'))
      setPlaceAllOpen(true);
  },[]);
  const [browserFocus, setBrowserFocus] = useState<{ id: string; revision: number } | null>(null);
  const boardProjectorRef = useRef<BoardProjector | null>(null);
  const browserDragRef = useRef<PointerDragSession|null>(null);
  const updateProjector = useCallback((projector:BoardProjector|null)=>{
    boardProjectorRef.current=projector;
  },[]);
  const beginBrowserDrag = useCallback((
    id:string, startX:number, startY:number, pointerId:number, captureTarget:Element,
  )=>{
    browserDragRef.current?.cancel();
    let started=false;
    let lastCandidate:ReturnType<typeof componentPlacementAtBoardXZ>=null;
    const projectAt=(x:number,y:number)=>{
      const state=useEditor.getState();
      const projected=boardProjectorRef.current?.(x,y);
      const instance=assemblyBoards(state.document).find(board=>
        board.id===projected?.boardId);
      const initial=state.document.placements?.find(p=>p.componentId===id)
        ??state.placementGesture?.candidate??id;
      lastCandidate=projected&&instance
        ?componentPlacementAtBoardXZ(state.document,initial,instance.id,
            projected.x,projected.z,projected.side)
        :null;
      state.updatePlacementGesture(lastCandidate);
    };
    browserDragRef.current=startPointerDrag({
      host:window,pointerId,captureTarget,cursorTarget:document.body,
      onMove:event=>{
        if(!started){
          if(Math.hypot(event.clientX-startX,event.clientY-startY)<6)return;
          const editor=useEditor.getState();
          if(!editor.beginPlacementGesture(id,'browser')){
            browserDragRef.current?.cancel();return;
          }
          started=true;
          setComponentMenu(null);
          setContextMenu(null);
          setActiveTab('assembly');
        }
        projectAt(event.clientX,event.clientY);
      },
      onFinish:commit=>{
        browserDragRef.current=null;
        if(!started)return;
        const editor=useEditor.getState();
        if(commit&&lastCandidate)editor.commitPlacementGesture();
        else editor.cancelPlacementGesture();
      },
    });
  },[]);
  useEffect(()=>()=>{browserDragRef.current?.cancel();},[]);
  const [helpOpen, setHelpOpen] = useState(false);
  const [aboutOpen,setAboutOpen]=useState(false);
  const [activeTab, setActiveTab] = useState<'assembly' | 'schematic' | 'build-guide'>('assembly');
  const pendingDisconnectHole=useEditor(state=>state.pendingDisconnectHole);
  const disconnectCandidate=useEditor(state=>{
    const hole=state.pendingDisconnectHole;
    if(!hole)return null;
    const match=(anchor:{boardId:string;face:'top'|'bottom';
      hole:{column:number;row:number}})=>
      anchor.boardId===(hole.boardId??'board-primary')&&
      anchor.face===(hole.side??'top')&&
      anchor.hole.column===hole.column&&anchor.hole.row===hole.row;
    const candidates=state.document.wires.filter(wire=>wire.end.kind==='connected'&&
      (match(wire.start)||match(wire.end.anchor)));
    // Do not disconnect an arbitrary occupant of a shared solder hole.
    return candidates.find(wire=>wire.id===state.selectedWireId)??candidates[0]??null;
  });
  const [discardDialogOpen,setDiscardDialogOpen]=useState(false);
  const saveMergeReview=useEditor(state=>state.saveMergeReview);
  useEffect(()=>{
    if(!saveMergeReview)return;
    const target=saveMergeReview.vertices[saveMergeReview.activeIndex];
    if(!target)return;
    setActiveTab('assembly');
    setCameraCommand(previous=>({...previous,
      focus:[target.point[0],target.point[1],target.point[2]],
      revision:previous.revision+1}));
  },[saveMergeReview]);
  const [schematicFocus, setSchematicFocus] = useState<SchematicFocusRequest | null>(null);
  const [modelSettingsOpen, setModelSettingsOpen] = useState(false);
  const [settingsInitialPage,setSettingsInitialPage]=useState<'display'|'navigation'|'kicad'|'models'>('display');
  const [themePreference,setThemePreference]=useState<ThemePreference>(loadThemePreference);
  const [systemDark,setSystemDark]=useState(currentSystemThemeIsDark);
  const isDarkTheme=resolveTheme(themePreference,systemDark)==='dark';
  useEffect(()=>{
    const media=window.matchMedia('(prefers-color-scheme: dark)');
    const sync=()=>setSystemDark(media.matches);
    sync();
    media.addEventListener('change',sync);
    return ()=>media.removeEventListener('change',sync);
  },[]);
  useEffect(()=>{
    applyThemePreference(themePreference,systemDark);
    saveThemePreference(themePreference);
  },[themePreference,systemDark]);
  const changeTheme=(next:ThemePreference)=>{
    applyThemePreference(next,currentSystemThemeIsDark());
    setThemePreference(next);
  };
  const [autoSyncKiCad,setAutoSyncKiCad]=useState(loadKiCadAutoSync);
  useEffect(()=>saveKiCadAutoSync(autoSyncKiCad),[autoSyncKiCad]);
  const [appLogOpen, setAppLogOpen] = useState(false);
  const [modelPreviewId, setModelPreviewId] = useState<string | null>(null);
  const [modelPreviewInitialTab,setModelPreviewInitialTab]=useState<'model'|'footprint'>('model');
  const [repairDialogOpen, setRepairDialogOpen] = useState(false);
  const [sourceReview,setSourceReview]=useState<{
    baseline:ProjectDocument;refreshed:KiCadImport;diff:KiCadSourceDiff;
  }|null>(null);
  const importInProgress = useRef(false);
  const notice = useEditor((state) => state.notice);
  const setNotice = useEditor((state) => state.setNotice);

  const project = useEditor((state) => state.document);
  const guideOpen = activeTab === 'build-guide';
  const show3D = activeTab !== 'schematic';
  const [referenceReplay, setReferenceReplay] = useState(0);
  const [earlyWires, setEarlyWires] = useState<NonNullable<BuildAccessFinding['earlyWire']>[]>([]);
  const guidePlan = useMemo(() => {
    if (!guideOpen) return undefined;
    const bridgeMethods = new Map<string, 'solder-only'>();
    for (const wire of project.wires) {
      if (wire.solderBridgeStart) bridgeMethods.set(wire.id, 'solder-only');
    }
    return planBuild(project, {bridgeMethods, earlyWires});
  }, [guideOpen, project, earlyWires]);
  const [guideStep, setGuideStep] = useState(0);
  const [finishedWireOpen, setFinishedWireOpen] = useState(false);
  const [skipWireDemos, setSkipWireDemos] = useState(false);
  const [guideSelection, setGuideSelection] = useState(0);
  const [autoPlayStep, setAutoPlayStep] = useState<number|null>(null);
  const [settledCamera, setSettledCamera] = useState<number|null>(null);
  const guideOperation = guidePlan?.operations[guideStep];
  const [guideSession, setGuideSession] = useState<BuildSession>({completedOperationIds: []});
  const [playback, setPlayback] = useState({operationId: '', time: 0, playing: false});
  const componentTask = guidePlan?.tasks.find(task=>task.id===guideOperation?.taskId && task.kind==='component');
  const componentPart = componentTask && guidePlan?.source.components.find(part=>part.key===(componentTask.sourceTaskId ?? componentTask.id));
  const activeTask = guidePlan?.tasks.find(task=>task.id===guideOperation?.taskId);
  const completedGuideSteps = useMemo(()=>new Set(guideSession.completedOperationIds),[guideSession]);
  const [collapsedGuideRuns, setCollapsedGuideRuns] = useState<ReadonlySet<string>>(() => new Set());
  const guideSidebar = useMemo(() => {
    const wires = new Map(guidePlan?.source.wires.map(part => [part.key, part]));
    const bridgePads = new Map<string, Set<string>>();
    for (const part of wires.values()) {
      if (!part.netId || !part.bridgeStart || !part.end) continue;
      const pads = bridgePads.get(part.netId) ?? new Set<string>();
      pads.add(part.bridgeStart.faceKey);
      pads.add(part.end.faceKey);
      bridgePads.set(part.netId, pads);
    }
    const tasks = (guidePlan?.tasks ?? []).map(task => {
      const wire = task.kind === 'wire' ? wires.get(task.sourceTaskId ?? task.id) : undefined;
      return {task, wire};
    });
    const runs: Array<typeof tasks> = [];
    const progress = new Map<string, Set<string>>();
    for (const row of tasks) {
      const netId = row.wire?.netId;
      const last = runs.at(-1);
      const previous = last?.[0];
      if (last && (netId ? previous?.wire?.netId === netId
        : row.task.kind === 'component' && previous?.task.kind === 'component')) last.push(row);
      else runs.push([row]);
      if (netId) {
        const ids = progress.get(netId) ?? new Set<string>();
        row.task.operationIds.forEach(id => ids.add(id));
        progress.set(netId, ids);
      }
    }
    const totals = new Map<string, number>();
    for (const run of runs) {
      const id = run[0].wire?.netId;
      if (id) totals.set(id, (totals.get(id) ?? 0) + 1);
    }
    const seen = new Map<string, number>();
    let groupNumber = 0;
    const groups = runs.map(run => {
      const id = run[0].wire?.netId;
      if (!id) return {run, number: 0, occurrence: 0, total: 0};
      const occurrence = (seen.get(id) ?? 0) + 1;
      seen.set(id, occurrence);
      return {run, number: ++groupNumber, occurrence, total: totals.get(id)!};
    });
    return {groups, progress, bridgePads};
  }, [guidePlan]);
  const selectedGuideRun = guideSidebar.groups.find(({run}) => run.some(({task}) => task.id === activeTask?.id))?.run[0].task.id;
  useEffect(() => {
    if (!selectedGuideRun) return;
    setCollapsedGuideRuns(previous => {
      if (!previous.has(selectedGuideRun)) return previous;
      const next = new Set(previous);
      next.delete(selectedGuideRun);
      return next;
    });
  }, [activeTask?.id, selectedGuideRun]);
  const taskSteps = useMemo(()=>guidePlan?.operations.flatMap((step,index)=>
    activeTask && step.taskId===activeTask.id ? [{step,index}] : []) ?? [],[guidePlan,activeTask]);
  const taskComplete = Boolean(activeTask?.operationIds.length &&
    activeTask.operationIds.every(id=>completedGuideSteps.has(id)));
  const finalPreparationStep = taskSteps.filter(({step})=>isWirePreparationKind(step.kind)).at(-1);
  const operationLabel = (step:BuildOperation) => isWirePreparationKind(step.kind)
    ? wirePreparationLabels[step.kind] : step.kind==='install-wires'
      ? (step.wireIds?.length===1?'Place wire':'Place wire bundle') : step.kind[0].toUpperCase()+step.kind.slice(1).replaceAll('-', ' ');
  const operationDetails: Record<BuildOperation['kind'], string> = {
    align: 'Match the highlighted pin to the board holes using the edge dimensions.',
    'install-component': 'Insert the leads through the aligned holes and seat the part.',
    'flip-to-solder': 'Turn the board over to reach the solder pads.',
    solder: 'Solder the highlighted joint now. Check that all leads and wire ends for that joint are seated first.',
    cut: 'Cut the wire to the length shown in the preview.',
    strip: 'Remove insulation from the indicated sections.',
    mark: 'Mark the insulation at the indicated distance from the wire tip.',
    bend: 'Make the bend at the indicated distance and angle.',
    twist: 'Twist the exposed wire ends together for the shared hole.',
    'install-wires': 'Seat the wire ends in the marked holes. Do not solder yet. Follow the later solder or bridge steps.',
    'make-bridge': 'Solder across the two highlighted pads once their leads and wire ends are in place.',
  };
  const preparationIds = taskSteps.filter(({step})=>isWirePreparationKind(step.kind)).map(({step})=>step.id);
  const solderLocations = useMemo(()=>{
    const locations=new Map<string,string>();
    if (!guidePlan) return locations;
    const boards=new Map(guidePlan.source.boards.map(board=>[board.id,board.name]));
    for (const [{boardId,hole}] of guidePlan.source.contactsByHole.values()) {
      locations.set(buildJointKey(boardId,hole,'bottom'),
        `${boards.get(boardId) ?? boardId}, hole ${hole.column+1}, ${hole.row+1}`);
    }
    return locations;
  },[guidePlan]);
  const checklistRows = taskSteps.flatMap(({step,index})=>{
    const location=step.kind==='solder' && step.jointKey ? solderLocations.get(step.jointKey) : undefined;
    const detail=location
      ? `Solder ${location} once all its leads and wire ends are seated.`
      : operationDetails[step.kind];
    const row={key:step.id,label:operationLabel(step),detail,index,finished:false,ids:[step.id]};
    return index===finalPreparationStep?.index ? [row,{
      key:'finished-wire',label:wirePreparationLabels.finished,
      detail:'Compare the prepared wire against the finished shape and dimensions.',index,finished:true,ids:preparationIds,
    }] : [row];
  });
  const currentChecklistIndex = checklistRows.findIndex(row=>row.index===guideStep && row.finished===finishedWireOpen);
  const guideTaskIndex = guidePlan?.tasks.findIndex(task => task.id === activeTask?.id) ?? -1;
  const canMoveGuideSubstep = currentChecklistIndex >= 0;

  const demoOperation = isComponentDemo(guideOperation, Boolean(componentTask));
  const demoReady = demoOperation;
  const insertionOperation = guideOperation?.kind==='install-wires' ? guideOperation : undefined;
  const insertionIds = insertionOperation?.wireIds;
  const insertionReady = Boolean(insertionIds?.length);
  const guideBridgeId = guideOperation?.kind==='make-bridge' ? guideOperation.wireIds?.[0] : undefined;
  const nextSolder = guidePlan && componentTask ? nextReadyTaskSolder(guidePlan,guideSession,componentTask.id) : -1;
  const bridgePart = guideBridgeId ? guidePlan?.source.wires.find(item=>item.wire.id===guideBridgeId) : undefined;
  const bridgeBoard = bridgePart && guidePlan?.source.boards.find(board=>board.id===bridgePart.bridgeStart?.anchor.boardId);
  const bridgeStartHole = bridgePart?.bridgeStart?.anchor.hole;
  const bridgeEndHole = bridgePart?.end?.anchor.hole;
  const bridgeReady = Boolean(bridgeBoard && bridgeStartHole && bridgeEndHole);
  const preparationKind = finishedWireOpen ? 'finished' :
    isWirePreparationKind(guideOperation?.kind) ? guideOperation.kind : undefined;
  const preparationPart = preparationKind && guidePlan?.source.wires.find(part=>part.key===(activeTask?.sourceTaskId ?? activeTask?.id));
  const preparationReady = Boolean(preparationKind && preparationKind!=='finished' && preparationPart);
  const finishedDimensions=useMemo(()=>preparationPart
    ? finishedWireDimensions(preparationPart.preparation) : [],[preparationPart]);
  const openFinishedWire=useCallback(()=>{
    if (!guidePlan || !preparationPart) return;
    const index=lastWirePreparationStep(guidePlan.operations,activeTask!.id);
    if (index<0) return;
    setAutoPlayStep(null);
    setPlayback({operationId:'',time:0,playing:false});
    setGuideStep(index);
    setFinishedWireOpen(true);
    setInspectorOpen(true);
  },[guidePlan,preparationPart,activeTask]);
  const isSolderOperation = guideOperation?.kind==='solder' || guideOperation?.kind==='make-bridge';
  const activeJointKey=guideOperation?.jointKey;
  const guideJoint = useMemo(()=>activeJointKey && guidePlan
    ? [...guidePlan.source.contactsByHole.values()].map(contacts=>contacts[0]).find(contact=>
      buildJointKey(contact.boardId,contact.hole,'bottom')===activeJointKey)
    : undefined,[guidePlan,activeJointKey]);
  const guideJointBoard = guideJoint && guidePlan?.source.boards.find(board=>board.id===guideJoint.boardId);
  const twistIds=guideOperation?.kind==='twist' ? guideOperation.wireIds : undefined;
  const twistWires=useMemo(()=>twistIds && guidePlan
    ? guidePlan.source.wires.filter(part=>twistIds.includes(part.wire.id)).map(part=>part.wire)
    : undefined,[twistIds,guidePlan]);
  const twistReady=Boolean(twistWires?.length && guideJoint && activeJointKey);
  const wireSolderDemo=Boolean(!componentTask && guideOperation &&
    guideOperation.kind==='solder' && guideJointBoard);
  const operationId = twistReady || wireSolderDemo || demoReady || bridgeReady || preparationReady || insertionReady ? guideOperation!.id : '';
  const demoTime = playback.operationId===operationId ? playback.time : 0;
  const guidePlaying = Boolean(operationId && playback.operationId === operationId && playback.playing);
  const guideCanPlay = Boolean(operationId && !finishedWireOpen);
  const insertionClock = useRef(0);
  const prepDetails = useMemo(()=>preparationKind && preparationPart
    ? wirePreparationFrame(preparationPart.preparation,preparationKind,0,guideOperation?.bendVertex)
    : undefined,[preparationKind,preparationPart,guideOperation?.bendVertex]);
  const stripCount=preparationKind==='strip' ? prepDetails?.stripSpans.length ?? 0 : 0;
  const stripIndex=Math.max(0,Math.min(stripCount-1,Math.floor(demoTime*stripCount)));
  const demoDuration = twistReady ? 2500 : insertionReady ? WIRE_INSERTION_MS : bridgeReady ? BRIDGE_DEMO_MS : preparationReady ? Math.max(2500,stripCount*2500) : 1800;
  const showGuideOperation=useCallback((index:number, autoplay:boolean)=>{
    setFinishedWireOpen(false);
    setPlayback({operationId:'',time:0,playing:false});
    setAutoPlayStep(autoplay ? index : null);
    setGuideStep(index);
    setGuideSelection(value=>value+1);
  },[]);
  const moveGuideStep = useCallback((direction: -1 | 1) => {
    const row = checklistRows[currentChecklistIndex + direction];
    if (currentChecklistIndex < 0 || !row) return;
    showGuideOperation(row.index, direction === 1 && !row.finished);
    setFinishedWireOpen(row.finished);
  }, [checklistRows, currentChecklistIndex, showGuideOperation]);
  const moveGuideTask = (direction: -1 | 1) => {
    if (!guidePlan || guideTaskIndex < 0) return;
    if (direction === -1 && guideTaskIndex === 0) {
      setPlayback({operationId:'',time:0,playing:false});
      setAutoPlayStep(null);
      setCameraCommand(previous => ({preset:'isometric', revision:previous.revision+1}));
      setGuideStage('access');
      return;
    }
    const task = guidePlan.tasks[guideTaskIndex + direction];
    if (!task) return;
    const index = guidePlan.operations.findIndex(operation => operation.taskId === task.id);
    if (index < 0) return;
    const skip = skipWireDemos && isWirePreparationKind(guidePlan.operations[index].kind);
    showGuideOperation(skip ? lastWirePreparationStep(guidePlan.operations,task.id) : index, direction === 1 && !skip);
    if (skip) setFinishedWireOpen(true);
  };
  const completeActiveTask=()=>{
    if (!guidePlan || !activeTask) return;
    setGuideSession(previous=>completeBuildTask(guidePlan,previous,activeTask.id));
    const index=nextBuildTaskIndex(guidePlan,guideSession,activeTask.id);
    if (index<0) {
      const last=guidePlan.operations.at(-1);
      if (last) {
        showGuideOperation(guidePlan.operations.length-1,false);
        setPlayback({operationId:last.id,time:1,playing:false});
      }
      return;
    }
    const next=guidePlan.operations[index];
    const skip=skipWireDemos && isWirePreparationKind(next.kind);
    showGuideOperation(skip ? lastWirePreparationStep(guidePlan.operations,next.taskId) : index,!skip);
    if (skip) setFinishedWireOpen(true);
  };
  const [guideStage, setGuideStage] = useState<BuildGuideStage>('terms');
  const [guideOrientationSeen, setGuideOrientationSeen] = useState(() => {
    try { return window.localStorage.getItem(BUILD_GUIDE_TOUR_SEEN_KEY)==='true'; }
    catch { return false; }
  });
  const [guideReferenceMarked, setGuideReferenceMarked] = useState(false);
  const [guideTourStep, setGuideTourStep] = useState(0);
  const [guideTermsAccepted, setGuideTermsAccepted] = useState(false);
  useEffect(()=>{
    if (!guideOpen || guideStage!=='assembly' || autoPlayStep!==guideStep ||
      !operationId || settledCamera!==cameraCommand.revision || !cameraCommand.guideFrame) return;
    const timer=window.setTimeout(()=>{
      setAutoPlayStep(null);
      setPlayback({operationId,time:0,playing:true});
    },180);
    return ()=>window.clearTimeout(timer);
  },[guideOpen,guideStage,autoPlayStep,guideStep,operationId,settledCamera,cameraCommand.revision,cameraCommand.guideFrame]);
  useEffect(() => {
    if (!guideOpen || guideStage!=='assembly' || !operationId ||
      playback.operationId!==operationId || !playback.playing) return;
    let previousTime: number | undefined;
    let frame = 0;
    let lastUpdate = 0;
    if (insertionReady) insertionClock.current=playback.time;
    const tick = (now: number) => {
      const delta = previousTime===undefined ? 0 : (now-previousTime)/demoDuration;
      previousTime=now;
      if (insertionReady) {
        insertionClock.current=Math.min(1,insertionClock.current+delta);
        if (insertionClock.current===1 || now-lastUpdate>=100) {
          lastUpdate=now;
          const time=insertionClock.current;
          setPlayback(previous=>previous.operationId===operationId && previous.playing
            ? {...previous,time,playing:time<1} : previous);
        }
        if (insertionClock.current===1) return;
      } else {
        setPlayback(previous=>{
          if(previous.operationId!==operationId || !previous.playing)return previous;
          const time=Math.min(1,previous.time+delta);
          return {...previous,time,playing:time<1};
        });
      }
      frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  }, [guideOpen, guideStage, operationId, playback.operationId, playback.playing,demoDuration,insertionReady]);
  const [guideFocusRequest, setGuideFocusRequest] = useState(0);
  const lastGuideFocusRequest = useRef(guideFocusRequest);
  useEffect(() => {
    if (!guideOpen || guideStage!=='assembly' || !guidePlan || !guideOperation) return;
    const preserveAngle = guideFocusRequest !== lastGuideFocusRequest.current;
    lastGuideFocusRequest.current = guideFocusRequest;
    if (preparationPart && preparationKind) {
      if (preparationKind==='finished') return;
      const frame=wirePreparationFocus(preparationPart.preparation,preparationKind,guideOperation.bendVertex,stripIndex);
      if (!preserveAngle) setCameraViewSide('component');
      setCameraCommand(previous=>({preset:preserveAngle ? previous.preset : 'isometric',revision:previous.revision+1,
        guideFrame:{...frame,closeUp:true,quick:preserveAngle || stripIndex>0,preserveAngle},
        onSettled:()=>setSettledCamera(previous.revision+1)}));
      return;
    }
    const route=guidePlan.source.wires.find(part=>part.key===(activeTask?.sourceTaskId ?? activeTask?.id));
    const board=bridgeBoard ?? guideJointBoard ??
      componentPart?.board ?? guidePlan.source.boards.find(item=>item.id===route?.start.anchor.boardId);
    if (!board) return;

    const flippedSolder=assemblyDemoBoardAngle(guideOperation.kind,0,Boolean(componentTask))!==0;
    const flip=guideOperation.kind==='flip-to-solder';
    const solderSide=!flippedSolder && !flip && (Boolean(route) || guideOperation.kind==='solder' ||
      componentPart?.placement.side==='bottom');
    const world=(x:number,y:number,z:number):Vec3=>{
      const [wx,wz]=boardToWorldXZ(board,x,z);
      return flippedSolder ? [wx,-y,-wz] : [wx,y,wz];
    };
    const [width,depth]=boardPhysicalSize(board.definition);
    const overview=[world(-width/2,0,-depth/2),world(width/2,0,depth/2)];
    let detail: readonly Vec3[]=overview;
    if (bridgeStartHole && bridgeEndHole) {
      const layout=placementDimensions(board,bridgeStartHole,true,[],true);
      detail=[...bridgePadCenters(board,[bridgeStartHole,bridgeEndHole]),
        ...layout.axes.map(({from})=>world(...from))];
    } else if (twistReady && guideJoint) {
      const [x,,z]=boardHoleWorld(board,guideJoint.hole);
      const y=-board.definition.thicknessMm+TWIST_PREVIEW_OFFSET_Y_MM;
      // Show the twist and a short length of both prepared insulated runs.
      const bundle=twistFocusPoints(twistWires??[],{
        boardId:guideJoint.boardId,hole:guideJoint.hole,face:'bottom',
      });
      detail=[[x-2,y,z-2],[x+2,y,z+2],...bundle];
    } else if (guideOperation.kind==='solder' && guideJoint) {
      // Frame the actual target pad; board-edge dimensions are for measuring,
      // not for setting the solder camera orbit target.
      detail=solderGuideFocusBounds(board,guideJoint.hole,flippedSolder);
    } else if (guideJoint) {
      const layout=placementDimensions(board,guideJoint.hole,true);
      detail=layout.axes.flatMap(({from,to})=>[world(...from),world(...to)]);
    } else if (componentPart?.footprint && guideOperation.kind!=='flip-to-solder') {
      const outline=placementExtent(board.definition,componentPart.placement,componentPart.footprint);
      const layout=placementDimensions(board,outline,solderSide,componentPart.leads.map(({attachment,padNumber})=>
        ({hole:attachment.hole,padNumber})));
      detail=[world(outline.left,0,outline.top),world(outline.right,0,outline.bottom),
        ...layout.axes.map(({from})=>world(...from))];
    } else if (insertionIds) {
      detail=guidePlan.source.wires.filter(part=>insertionIds.includes(part.wire.id))
        .flatMap(part=>part.wire.points);
      const lift=wireInsertionOffset(0)[1];
      detail=[...detail,...detail.map(([x,y,z]):Vec3=>[x,y+lift,z])];
    } else if (route) {
      detail=guideOperation.bendVertex===undefined ? route.wire.points :
        route.wire.points.slice(Math.max(0,guideOperation.bendVertex-1),guideOperation.bendVertex+2);
    }
    if (!preserveAngle) setCameraViewSide(solderSide?'solder':'component');
    setCameraCommand(previous=>({preset:preserveAngle ? previous.preset : solderSide?'bottom':'isometric',revision:previous.revision+1,
      guideFrame:{overview,detail,closeUp:twistReady,quick:preserveAngle,preserveAngle,
        // Already-visible solder joints use a smooth pan at current zoom.
        // Offscreen or opposite-face joints retain the wide camera movement.
        panIfVisible:guideOperation.kind==='solder'&&guideJoint
          ? {point:solderGuideFocusPoint(board,guideJoint.hole,flippedSolder),
            normalY:flippedSolder?1:-1} : undefined,
        direction:twistReady ? [0.7,-0.55,0.7] : insertionIds ? [0.24,-1,0.46] : undefined},
      onSettled:()=>setSettledCamera(previous.revision+1)}));
  },[guideFocusRequest,guideOpen,guideStage,guidePlan,guideOperation,guideSelection,bridgeBoard,bridgeStartHole,bridgeEndHole,
    componentPart,demoReady,preparationPart,preparationKind,stripIndex,insertionIds,guideJoint,guideJointBoard,twistReady,componentTask,activeTask]);
  const guideReviewOpen = guideStage === 'access';
  const placementPreviewOpen = guideOpen && guideStage==='placement-pdf';
  const placementPages = useMemo(()=>placementPreviewOpen && guidePlan
    ? placementSheets(guidePlan.source) : [],[placementPreviewOpen,guidePlan]);
  const advanceGuide = () => {
    if (guideStage==='reference') setGuideReferenceMarked(true);
    setGuideStage(stage => stage==='access' && guideReferenceMarked
      ? 'assembly' : nextBuildGuideStage(stage, guideTermsAccepted));
  };
  const [findingId, setFindingId] = useState<string | null>(null);
  const [checkedFindings, setCheckedFindings] = useState<ReadonlySet<string>>(() => new Set());
  const guideStarted = guideOpen && guideStage!=='terms';
  const buildPreview = useMemo(() => guidePlan
    ? guideReviewOpen ? buildGuideReview(guidePlan.source)
      : projectBuild(guidePlan, guideSession, guideOperation?.id, true)
    : undefined, [guidePlan, guideOperation, guideReviewOpen, guideSession]);
  useEffect(() => {setGuideStep(0); setFinishedWireOpen(false); setSkipWireDemos(false); setAutoPlayStep(null); setFindingId(null); setCheckedFindings(new Set()); setGuideReferenceMarked(false); setGuideTourStep(0); setGuideStage('terms'); setGuideTermsAccepted(false); setEarlyWires([]); setGuideSession({completedOperationIds:[]}); setPlayback({operationId:'',time:0,playing:false});}, [project]);
  const kicad = project.kicad;
  const modelRecords=useModelAssets(state=>state.records);
  const guideFindings = useMemo(() => {
    if (!guideStarted) return [];
    const bodies = (project.placements ?? []).flatMap(placement => {
      const model = componentWorldMeshes(project, placement, modelRecords);
      if (!model) return [];
      return [{componentId: placement.componentId, min: model.bounds.min.toArray(),
        max: model.bounds.max.toArray()}];
    });
    return findBuildAccess(deriveBuildSource(project), {bodies, intersectingPairs: modelCollisionPairs(project, modelRecords)});
  }, [guideStarted, project, modelRecords]);
  const sanityChecked = guideFindings.every(finding => checkedFindings.has(finding.id));
  const findingIndex = guideFindings.findIndex(finding => finding.id === findingId);
  const guideFinding = guideReviewOpen ? guideFindings[findingIndex] : undefined;
  const selectedFindingRow = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (guideReviewOpen && guideFinding) selectedFindingRow.current?.scrollIntoView({block:'nearest'});
  }, [guideReviewOpen, guideFinding?.id]);
  const earlyWireChoice = guideFinding?.earlyWire;
  const earlyWireConfirmed = Boolean(earlyWireChoice && earlyWires.some(choice =>
    choice.wireId===earlyWireChoice.wireId && choice.componentId===earlyWireChoice.componentId));
  const toggleEarlyWire = () => {
    if (!earlyWireChoice) return;
    setEarlyWires(previous => {
      const choices = previous;
      return earlyWireConfirmed ? choices.filter(choice =>
        choice.wireId!==earlyWireChoice.wireId || choice.componentId!==earlyWireChoice.componentId)
        : [...choices, earlyWireChoice];
    });
  };
  const inspectFinding = (finding: BuildAccessFinding) => {
    setFindingId(finding.id);
    const side = finding.side ?? 'solder';
    const boards = assemblyBoards(project).map(board => {
      const [width, depth] = boardWorldSize(board);
      const [x, z] = board.positionMm;
      return {componentId: board.id,
        min: [x-width/2, -board.definition.thicknessMm, z-depth/2] as Vec3,
        max: [x+width/2, 0, z+depth/2] as Vec3};
    });
    // Pad locations can be on the board's center plane. Aim just outside
    // the inspected face so its own board doesn't hide the pad.
    const target: [number, number, number] = [...finding.focus];
    const boardAtTarget = boards.find(({min,max}) =>
      target[0]>=min[0] && target[0]<=max[0] && target[2]>=min[2] && target[2]<=max[2] &&
      target[1]>=min[1]-0.75 && target[1]<=max[1]+0.75);
    if (boardAtTarget) {
      target[1] = side === 'solder' ? boardAtTarget.min[1]-0.8 : boardAtTarget.max[1]+0.8;
    }
    const bodies = componentObstacles(project, modelRecords);
    const targetBodies = new Set(finding.componentBounds?.map(body => body.componentId));
    const cameraPosition = findAccessCameraPosition(target, side, [...bodies, ...boards], targetBodies);
    setCameraViewSide(side);
    setCameraCommand(previous => ({preset:'isometric', focus:target, accessCamera:cameraPosition,
      revision:previous.revision+1}));
  };
  const missingRouteModels=(project.placements??[]).filter(placement=>{
    const part=kicad?.components.find(component=>component.id===placement.componentId);
    return Boolean(part&&modelRecords[part.footprint]?.status!=='ready');
  }).length;
  // Routing alternatives are disposable session data, never part of the
  // project document or undo history. Only ten candidates stay in memory.
  const [routeSettings,setRouteSettings]=useState<RouteSettings>(() => {
    try {
      const saved=window.localStorage.getItem('protobo.route.preferences.v3');
      if(saved){
        const parsed=JSON.parse(saved) as Partial<RouteSettings>;
        if(parsed.side&&Number.isFinite(parsed.budgetSeconds)&&
          Number.isFinite(parsed.flatSearchEffort))return {...DEFAULT_ROUTE_SETTINGS,...parsed};
      }
    }catch{/* Invalid local routing settings fall back to defaults. */}
    return {...DEFAULT_ROUTE_SETTINGS};
  });
  useEffect(()=>{
    window.localStorage.setItem('protobo.route.preferences.v3',JSON.stringify(routeSettings));
  },[routeSettings]);
  const routeKey=useMemo(()=>JSON.stringify([physicalRoutingKey(project),routeSettings]),
    [project,routeSettings]);
  type RouteRun={key:string;candidates:RouteCandidate[];reason:string|null;attempts:number};
  const [routeRun,setRouteRun]=useState<RouteRun|null>(null);
  const [routeBusy,setRouteBusy]=useState(false);
  const [routeProgress,setRouteProgress]=useState<RouteProgress|null>(null);
  const [routeSelectedId,setRouteSelectedId]=useState<string|null>(null);
  const [routeApplied,setRouteApplied]=useState<{candidateId:string;wireIds:string[]}|null>(null);
  const [routeSwitchConfirm,setRouteSwitchConfirm]=useState<string|null>(null);
  const [routeOnDisk,setRouteOnDisk]=useState(false);
  const routeEditing=useEditor(state=>Boolean(state.editSession));
  useEffect(()=>{
    if(routeEditing&&managerTab==='routing')setManagerTab('circuit');
  },[routeEditing,managerTab]);
  const routeCacheSaving=useRef<Promise<void>>(Promise.resolve());
  const routeGenerationRef=useRef(0);
  const routeCacheEpoch=useRef(0);
  const [routeCommandConfirm,setRouteCommandConfirm]=useState<CommandId|'contextual-w'|null>(null);
  useEffect(()=>()=>{if(isTauri()){
    void invoke('cancel_autorouter').catch(()=>undefined);
    void invoke('routing_cache_clear').catch(()=>undefined);
  }},[]);
  const bypassRouteConfirmationRef=useRef(false);
  const rankedRouteCandidates=useMemo(
    ()=>[...(routeRun?.candidates??[])].sort(compareRouteCandidates).slice(0,10),
    [routeRun]);
  useEffect(()=>{
    setRouteSelectedId(current=>rankedRouteCandidates.some(c=>c.id===current)
      ?current:rankedRouteCandidates[0]?.id??null);
  },[rankedRouteCandidates]);
  const activeRoute=rankedRouteCandidates.find(c=>c.id===routeSelectedId)??null;
  const routeCandidateBase=useMemo(()=>{
    if(!routeApplied)return project;
    const ids=new Set(routeApplied.wireIds);
    return {...project,wires:project.wires.filter(w=>!ids.has(w.id)),
      junctions:project.junctions?.filter(j=>j.wireIds.every(id=>!ids.has(id)))};
  },[project,routeApplied]);
  const routePreviewValid=useMemo(()=>Boolean(activeRoute&&
    routeRun?.key===routeKey&&candidateValid(
      routeCandidateBase,activeRoute,componentObstacles(routeCandidateBase))),
    [activeRoute,routeCandidateBase,routeRun?.key,routeKey]);
  const routePreview=routePreviewValid?activeRoute:null;
  // The applied route is already in the document. Do not draw a second
  // competing alternative on top until the user confirms replacement.
  const routePreviewWires=routeApplied?undefined:routePreview?.wires;

  const startRouteGeneration=useCallback((extendBudget=false)=>{
    if(routeBusy)return;
    const continuing=extendBudget&&routeRun?.key===routeKey&&
      !routeApplied&&!routeRun.candidates.some(c=>c.stats.unrouted===0);
    if(extendBudget&&!continuing)return;
    if(useEditor.getState().editSession){
      setNotice('Accept or discard the active edit mode before autorouting.');
      return;
    }
    if(!isTauri()){
      setRouteRun({key:routeKey,candidates:[],attempts:0,
        reason:'Automatic routing requires the Rust desktop backend.'});
      return;
    }
    const document=useEditor.getState().document;
    // Prompt only on explicit generation, never when opening a manager tab.
    if(document.wires.length&&!electricalForProject(document).airwires.length){
      setReroutePrompt(true);return;
    }
    const generation=++routeGenerationRef.current;
    ++routeCacheEpoch.current;
    const obstacles=componentObstacles(document);
    const settings=routeSettings;
    const {request,missingContacts}=buildNativeRequest(document,settings,obstacles,generation);
    const priorAttempts=continuing?(routeRun?.attempts??0):0;
    request.iterationOffset=priorAttempts;
    if(continuing){
      setRouteRun(previous=>previous?.key===routeKey
        ?{...previous,reason:null}:previous);
    }else{
      setRouteRun(null);
      setRouteApplied(null);
      setRouteSelectedId(null);
    }
    setRouteOnDisk(false);
    setRouteBusy(true);
    setRouteProgress(null);
    const key=JSON.stringify([physicalRoutingKey(document),settings]);
    let acceptedCount=0;
    let firstFailure='';
    const ingest=(incoming:RouteCandidate)=>{
      const review=reviewNativeCandidate(document,settings,incoming,obstacles);
      if(!firstFailure&&review.rejected.length)
        firstFailure=review.rejected[0].reasons[0]??'Invalid wire';
      const valid=review.accepted;
      if(!valid)return false;
      acceptedCount++;
      setRouteRun(previous=>{
        const entries=previous?.key===key?[...previous.candidates,valid]:[valid];
        const unique=new Map<string,RouteCandidate>();
        for(const candidate of entries)
          if(!unique.has(candidate.signature))unique.set(candidate.signature,candidate);
        return {key,candidates:[...unique.values()].sort(compareRouteCandidates).slice(0,10),
          reason:null,attempts:previous?.key===key?previous.attempts:priorAttempts};
      });
      return true;
    };
    void (async()=>{
      const unlisten:(()=>void)[]=[];
      try{
        const offProgress=await listen<{requestId:number;progress:RouteProgress}>(
          'routing:native-progress',event=>{
            if(generation!==routeGenerationRef.current||
              event.payload.requestId!==generation)return;
            setRouteProgress(event.payload.progress);
          });
        unlisten.push(offProgress);
        const offCandidate=await listen<{requestId:number;candidate:RouteCandidate}>(
          'routing:native-candidate',event=>{
            if(generation!==routeGenerationRef.current||
              event.payload.requestId!==generation)return;
            ingest(event.payload.candidate);
          });
        unlisten.push(offCandidate);
        if(generation!==routeGenerationRef.current)return;
        const output=await invoke<NativeResult>('run_autorouter',{input:request});
        if(generation!==routeGenerationRef.current)return;
        for(const candidate of output.candidates){
          if(generation!==routeGenerationRef.current)break;
          ingest(candidate);
          await new Promise<void>(resolve=>window.requestAnimationFrame(()=>resolve()));
        }
        if(generation!==routeGenerationRef.current)return;
        const reason=acceptedCount===0&&output.candidates.length
          ?'None of the generated plans passed physical and electrical validation.'+
            (firstFailure?' First issue: '+firstFailure:'')
          :output.reason??(missingContacts.length
            ?'Some nets have missing through-hole contacts: '+missingContacts.join(', ')
            :null);
        setRouteRun(previous=>({
          key,candidates:previous?.key===key?previous.candidates:[],
          reason,attempts:priorAttempts+Math.max(1,output.attempts),
        }));
      }catch(error){
        if(generation===routeGenerationRef.current){
          reportAppEvent('ERROR','rust-autorouting',error);
          setRouteRun(previous=>({key,candidates:continuing&&previous?.key===key
            ?previous.candidates:[],attempts:priorAttempts,
            reason:'Native Rust autorouter error: '+
              (error instanceof Error?error.message:String(error))}));
        }
      }finally{
        for(const release of unlisten)release();
        if(generation===routeGenerationRef.current)setRouteBusy(false);
      }
    })();
  },[routeSettings,routeKey,routeRun,routeBusy,routeApplied,setNotice]);

  const cancelRouteGeneration=useCallback(()=>{
    ++routeGenerationRef.current;
    if(isTauri())void invoke('cancel_autorouter').catch(error=>
      reportAppEvent('ERROR','rust-autorouting-cancel',error));
    setRouteBusy(false);
  },[]);

  // Save on leaving the Routing manager. After the file is written, unload
  // the full wire trees and graphics from React and the 3D viewport.
  useEffect(()=>{
    if((managerTab==='routing'&&activeTab==='assembly'&&!routeEditing)||routeBusy||!routeRun?.candidates.length||!isTauri())
      return;
    const current=routeRun;
    const epoch=routeCacheEpoch.current;
    routeCacheSaving.current=routeCacheSaving.current.then(async()=>{
      if(epoch!==routeCacheEpoch.current)return;
      await invoke('routing_cache_save',{key:current.key,
        candidates:current.candidates.slice(0,10),reason:current.reason,
        attempts:current.attempts});
      if(epoch!==routeCacheEpoch.current)return;
      setRouteOnDisk(true);
      setRouteRun(existing=>existing===current?null:existing);
    }).catch(error=>reportAppEvent('WARN','routing-cache-save',error));
  },[managerTab,activeTab,routeRun,routeBusy,routeEditing]);
  useEffect(()=>{
    if(managerTab!=='routing'||activeTab!=='assembly'||routeEditing||!routeOnDisk||routeBusy||!isTauri())return;
    let active=true;
    const epoch=routeCacheEpoch.current;
    void routeCacheSaving.current.then(()=>invoke<RouteRun|null>('routing_cache_load'))
      .then(cached=>{
        if(!active||epoch!==routeCacheEpoch.current)return;
        if(cached)setRouteRun({...cached,candidates:cached.candidates.slice(0,10)});
        setRouteOnDisk(false);
      }).catch(error=>{
        if(active)reportAppEvent('WARN','routing-cache-load',error);
      });
    return ()=>{active=false};
  },[managerTab,activeTab,routeOnDisk,routeBusy,routeEditing]);

  const selectRoute=useCallback((id:string)=>{
    setRouteSelectedId(id);
    if(routeApplied&&routeApplied.candidateId!==id)setRouteSwitchConfirm(id);
  },[routeApplied]);
  const removeRoute=useCallback((id:string)=>{
    setRouteRun(previous=>previous?{
      ...previous,candidates:previous.candidates.filter(c=>c.id!==id),
    }:null);
    setRouteSelectedId(current=>current===id?null:current);
    setRouteSwitchConfirm(current=>current===id?null:current);
    // Removing an alternative does not delete already-applied project wires.
  },[]);
  const applySelectedRoute=useCallback(()=>{
    if(!routePreview||routeRun?.key!==routeKey){
      setNotice('This routing alternative is no longer valid for the current circuit.');
      return false;
    }
    const editor=useEditor.getState();
    const baselineIds=new Set(routeCandidateBase.wires.map(w=>w.id));
    if(!editor.applyRoutingCandidate(routePreview,routeApplied?.wireIds??[]))return false;
    const wireIds=useEditor.getState().document.wires
      .filter(w=>!baselineIds.has(w.id)).map(w=>w.id);
    setRouteApplied({candidateId:routePreview.id,wireIds});
    setRouteSwitchConfirm(null);
    return true;
  },[routePreview,routeRun?.key,routeKey,routeCandidateBase,routeApplied,setNotice]);
  const selectedComponentId = useEditor((state) => state.selectedComponentId);
  const selectedComponentIds=useEditor(state=>state.selectedComponentIds);
  const placementGesture = useEditor(state=>state.placementGesture);
  const editSession=useEditor(state=>state.editSession);
  // Saved projects with unresolved footprints offer the same repair workflow.
  useEffect(() => {
    setRepairDialogOpen(Boolean(kicad?.missingFootprints?.length));
  }, [project.id, kicad?.sourcePath]);
  // Begin preparing every referenced footprint model as soon as an assembly
  // is opened or its KiCad source is imported, not when a part is placed.
  useEffect(() => {
    if (!kicad) {
      clearModelResources();
      return;
    }
    const placed = (project.placements ?? []).map(p => p.componentId);
    return prepareProjectModels(kicad, selectedComponentId, placed);
  }, [kicad, project.id]);
  useEffect(() => {
    if (!kicad || !selectedComponentId) return;
    const component = kicad.components.find(c => c.id === selectedComponentId);
    if (component?.footprint) prioritizeFootprint(component.footprint);
  }, [selectedComponentId, kicad]);
  useEffect(() => {
    if (!kicad) {
      setActiveTab('assembly');
      setSchematicFocus(null);
    }
  }, [kicad]);
  const observedDocument = useRef(project);
  const documentChangeInProgress = useRef(false);
  const closingInProgress = useRef(false);

  const runNative = useCallback(async (action: () => Promise<boolean>) => {
    try { return await action(); }
    catch (error) {
      reportAppEvent('ERROR', 'native-action', error);
      setNotice(error instanceof Error ? error.message : String(error));
      return false;
    }
  }, [setNotice]);

  // Every document revision, including undo back to a clean state, refreshes
  // the private recovery file. Manual Save is a separate file operation.
  useEffect(() => {
    if (observedDocument.current === project) return;
    observedDocument.current = project;
    if (!isTauri()) return;
    const timer = window.setTimeout(() => {
      // Do not recreate a recovery copy when Save completed during debounce.
      if(!isDocumentDirty(useEditor.getState()))return;
      void writeRecoverySnapshot(project).catch((error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error);
        console.error('Recovery snapshot failed:', reason);
        setNotice(`Recovery autosave failed: ${reason}`);
      });
    }, RECOVERY_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [project, setNotice]);

  const requestDocumentAction = useCallback(async (action: 'new' | 'open') => {
    if (documentChangeInProgress.current || closingInProgress.current || importInProgress.current) return;
    documentChangeInProgress.current = true;
    try {
      if (!await confirmReplacingModifiedDocument()) return;
      if (action === 'new') {
        setStartupError(null);
        setStartupOpen(true);
      } else if (await openAssembly()) {
        setActiveTab('assembly');
        setStartupOpen(false);
      }
    } catch (error) {
      reportAppEvent('ERROR', 'project-open-new', error);
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      documentChangeInProgress.current = false;
    }
  }, [setNotice]);

  // Covers the custom X button, Alt+F4 and native window-close requests.
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    const appWindow = getCurrentWindow();
    void appWindow.onCloseRequested((event) => {
      const action=requestSafeClose(event,{
        dirty:isDocumentDirty(useEditor.getState()),
        busy:closingInProgress.current||documentChangeInProgress.current,
        confirm:confirmReplacingModifiedDocument,
        destroy:()=>appWindow.destroy(),
      });
      if(!action)return;
      closingInProgress.current=true;
      void action.catch(error=>{
        reportAppEvent('ERROR','window-close',error);
        setNotice(error instanceof Error?error.message:String(error));
      }).finally(()=>{closingInProgress.current=false;});
    }).then((cleanup) => {
      if (disposed) cleanup();
      else unlisten = cleanup;
    }).catch((error: unknown) => {
      reportAppEvent('ERROR', 'window-close-handler', error);
      setNotice(`Unable to protect unsaved work on window close: ${String(error)}`);
    });
    return () => { disposed = true; unlisten?.(); };
  }, [setNotice]);

  const locateComponent = useCallback((id: string) => {
    useEditor.getState().selectComponent(id);
    const present = useEditor.getState().document.kicad?.sheets.some(sheet =>
      sheet.locations?.some(location => location.componentId === id));
    if (!present) {
      setNotice('No schematic position for this component. Reimport KiCad to refresh symbol mapping.');
      return;
    }
    setActiveTab('schematic');
    setSchematicFocus(prev => ({ componentId: id, revision: (prev?.revision ?? 0) + 1 }));
    setNotice(null);
  }, [setNotice]);

  const componentAction = useCallback((action: ComponentMenuAction, id: string) => {
    const state = useEditor.getState();
    const source = state.document.kicad;
    if (!source?.components.some(component => component.id === id)) return;
    state.selectComponent(id);
    const placement = state.document.placements?.find(item => item.componentId === id);
    switch (action) {
      case 'schematic':
        locateComponent(id);
        break;
      case 'board':
        if (!placement) {
          setNotice('This component has not been placed on the board.');
          break;
        }
        setActiveTab('assembly');
        setAssemblyView(view=>({...view,visibility:{...view.visibility,board:true}}));
        const instances=assemblyBoards(state.document);
        const owner=instances.find(b=>b.id===(placement.boardId??instances[0].id))??instances[0];
        const [x,z]=placement.freePositionMm
          ?? (([hx,,hz])=>[hx,hz] as [number,number])(
            holePosition(owner.definition,placement.anchorHole));
        const [worldX,worldZ]=rotateBoardVector(x,z,owner.rotationQuarterTurns);
        const focus: [number, number, number] = [
          owner.positionMm[0]+worldX,
          placement.side==='bottom'?-owner.definition.thicknessMm:0,
          owner.positionMm[1]+worldZ,
        ];
        setCameraCommand(previous => ({
          ...previous,
          focus,
          revision: previous.revision + 1,
        }));
        setNotice(null);
        break;
      case 'browser':
        setBrowserOpen(true);
        setBrowserFocus(previous => ({ id, revision: (previous?.revision ?? 0) + 1 }));
        setNotice(null);
        break;
      case 'model':
        setModelPreviewInitialTab('model');
        setModelPreviewId(id);
        break;
      case 'lock':
        if (placement) state.setSelectedPlacementLocked(true);
        break;
      case 'unlock':
        if (placement) state.setSelectedPlacementLocked(false);
        break;
      case 'flip':
        if (placement && !placement.locked) state.flipSelectedComponent();
        break;
      case 'unplace':
        if (placement && !placement.locked) requestUnplace(id);
        break;
      case 'place':
        if(!placement)state.placeComponents([id]);
        break;
    }
  }, [locateComponent, setNotice,requestUnplace]);


  /** A new assembly is only created AFTER a KiCad import succeeds.
   * Cancelled pickers and failed imports leave the startup gate open. */
  const startNewProject=useCallback(async()=>{
    if(importInProgress.current||documentChangeInProgress.current||startupBusy)return;
    setStartupError(null);
    setStartupBusy(true);
    importInProgress.current=true;
    try{
      if(!isTauri())throw new Error('Project creation requires the EddyCraft desktop application.');
      const chosen=await open({title:'Select a KiCad project',
        multiple:false,directory:false,
        filters:[{name:'KiCad Project',extensions:['kicad_pro']}]});
      if(typeof chosen!=='string')return;
      const loading=beginLoading('Importing KiCad project',{priority:25,blocking:true});
      let transferred=false;
      try {
        const data=await invoke<KiCadImport>('import_kicad_project',{path:chosen});
        const basename=chosen.split(/[\\/]/).pop()?.replace(/\.kicad_pro$/i,'') || 'Untitled';
        loading.setLabel('Preparing project geometry');
        await allowLoadingPaint();
        useEditor.getState().setDocument({...createDocument(),name:basename,kicad:data});
        handOffProjectLoad(useEditor.getState().document,loading);
        transferred=true;
        setActiveTab('assembly');
        setSchematicFocus(null);
        setBoardLibraryOpen(false);
        setRepairDialogOpen(Boolean(data.missingFootprints?.length));
        setStartupOpen(false);
        setNotice(null);
      } finally {
        if(!transferred)cancelProjectLoad(loading);
      }
    }catch(error){
      reportAppEvent('ERROR','new-project-kicad',error);
      setStartupError(error instanceof Error?error.message:String(error));
    }finally{
      setStartupBusy(false);
      importInProgress.current=false;
    }
  },[startupBusy,setNotice]);
  const startExistingProject=useCallback(async()=>{
    if(startupBusy)return;
    setStartupBusy(true);
    setStartupError(null);
    try{
      if(await openAssembly()){
        setActiveTab('assembly');
        setStartupOpen(false);
      }
    }catch(error){
      reportAppEvent('ERROR','open-project-startup',error);
      setStartupError(error instanceof Error?error.message:String(error));
    }finally{setStartupBusy(false);}
  },[startupBusy]);

  const openRecentProject=useCallback(async(path:string)=>{
    if(startupBusy||documentChangeInProgress.current)return;
    if(!startupOpen&&!await confirmReplacingModifiedDocument())return;
    setStartupBusy(true);
    setStartupError(null);
    try{
      if(await openAssembly(path)){
        setActiveTab('assembly');
        setStartupOpen(false);
        setRecentProjectsOpen(false);
      }
    }catch(error){
      reportAppEvent('ERROR','open-recent',error);
      const detail=error instanceof Error?error.message:String(error);
      if(startupOpen)setStartupError(detail);else setNotice(detail);
    }finally{setStartupBusy(false);}
  },[startupBusy,startupOpen,setNotice]);

  // An associated .eddy file can arrive at cold startup, or by double-click
  // while EddyCraft is already running. Preserve the same unsaved-change guard
  // used for recent projects and normal Open.
  const lastOsOpen=useRef<{path:string;at:number}|null>(null);
  useEffect(()=>{
    if(!isTauri())return;
    let live=true;
    let unsubscribe:(()=>void)|undefined;
    const openAssociated=(path:string)=>{
      if(!/\.eddy$/i.test(path))return;
      const now=Date.now();
      if(lastOsOpen.current?.path===path && now-lastOsOpen.current.at<1500)return;
      lastOsOpen.current={path,at:now};
      void openRecentProject(path);
    };
    void listen<string>('eddycraft:open-project',event=>{
      if(live)openAssociated(event.payload);
    }).then(cleanup=>{
      if(!live){cleanup();return;}
      unsubscribe=cleanup;
      void invoke<string|null>('take_pending_project_open')
        .then(path=>{if(live&&path)openAssociated(path);})
        .catch(error=>reportAppEvent('WARN','associated-project-open',error));
    }).catch(error=>reportAppEvent('WARN','associated-project-listener',error));
    return()=>{live=false;unsubscribe?.();};
  },[openRecentProject]);

  const restoreRecovery=useCallback(async(snapshotId:string)=>{
    if(startupBusy||importInProgress.current)return;
    setStartupBusy(true);setStartupError(null);
    const task=beginLoading('Restoring interrupted circuit',{priority:25,blocking:true});
    let transferred=false;
    try{
      const contents=await readRecoverySnapshot(snapshotId);
      const value:unknown=JSON.parse(contents);
      if(!isProjectDocument(value))
        throw new Error('Recovery snapshot is not a valid EddyCraft circuit.');
      task.setLabel('Preparing recovered circuit');
      await allowLoadingPaint();
      useEditor.getState().restoreRecoveryDocument(value);
      handOffProjectLoad(useEditor.getState().document,task);
      transferred=true;
      setActiveTab('assembly');
      setStartupOpen(false);
    }catch(error){
      reportAppEvent('ERROR','recovery-restore',error);
      setStartupError(error instanceof Error?error.message:String(error));
    }finally{
      if(!transferred)cancelProjectLoad(task);
      setStartupBusy(false);
    }
  },[startupBusy]);

  const discardRecovery=useCallback(async(snapshotId:string)=>{
    if(startupBusy)return;
    try{
      const answer=await message(
        'Discard this private recovery copy? Manually saved project files are unaffected.',{
          title:'Discard recovery',kind:'warning',
          buttons:{yes:'Discard',no:'Keep',cancel:'Cancel'},
        });
      if(answer!=='Yes'&&answer!=='Discard')return;
      await discardRecoverySnapshot(snapshotId);
      setRecoveries(current=>current.filter(entry=>entry.snapshotId!==snapshotId));
    }catch(error){
      setStartupError('Could not discard recovery: '+
        (error instanceof Error?error.message:String(error)));
    }
  },[startupBusy]);

  const refreshKiCad=useCallback(async()=>{
    const state=useEditor.getState();
    const baseline=state.document;
    if(!baseline.kicad){
      setNotice('This circuit has no linked KiCad project.');
      return;
    }
    if(state.editSession||state.placementGesture||state.wireHandleDragging){
      setNotice('Finish the active editing mode before checking KiCad.');
      return;
    }
    if(importInProgress.current||sourceReview)return;
    if(!isTauri()){
      setNotice('KiCad synchronization requires the desktop application.');
      return;
    }
    importInProgress.current=true;
    const task=beginLoading('Checking KiCad source',{priority:25,blocking:true});
    try{
      const refreshed=await invoke<KiCadImport>('import_kicad_project',{
        path:baseline.kicad.sourcePath,
      });
      if(useEditor.getState().document!==baseline){
        setNotice('Circuit changed during KiCad import. Check for changes again.');
        return;
      }
      const diff=compareKiCadSources(baseline.kicad,refreshed,baseline);
      if(!diff.changes.length){
        setNotice('KiCad source is up to date.');
        return;
      }
      setSourceReview({baseline,refreshed,diff});
    }catch(error){
      reportAppEvent('ERROR','kicad-synchronization-check',error);
      setNotice('Could not refresh KiCad: '+
        (error instanceof Error?error.message:String(error)));
    }finally{
      task.finish();importInProgress.current=false;
    }
  },[setNotice,sourceReview]);

  // A stable native source change begins the same explicit review as the
  // manual Check command. Watching is separate from document mutations.
  const refreshKiCadRef=useRef(refreshKiCad);
  refreshKiCadRef.current=refreshKiCad;

  useEffect(()=>{
    if(!isTauri()||startupOpen||!kicad?.sourcePath||!autoSyncKiCad)return;
    const sourcePath=kicad.sourcePath;
    let disposed=false;
    const listener=listen<{sourcePath:string}>('kicad-source-changed',event=>{
      if(disposed||event.payload.sourcePath!==sourcePath)return;
      if(useEditor.getState().document.kicad?.sourcePath!==sourcePath)return;
      void refreshKiCadRef.current();
    });
    const started=invoke<number>('start_kicad_watch',{sourcePath});
    void started.catch(error=>reportAppEvent('WARN','kicad-watch-start',error));
    return ()=>{
      disposed=true;
      void listener.then(unlisten=>unlisten())
        .catch(error=>reportAppEvent('WARN','kicad-watch-listener',error));
      void started.then(lease=>invoke<void>('stop_kicad_watch',{lease}))
        .catch(error=>reportAppEvent('WARN','kicad-watch-stop',error));
    };
  },[project.id,kicad?.sourcePath,startupOpen,autoSyncKiCad]);

  const locateKiCadSource=useCallback(async()=>{
    const state=useEditor.getState();
    const baseline=state.document;
    if(state.editSession||state.placementGesture||state.wireHandleDragging){
      setNotice('Finish the active edit before relinking KiCad.');
      return;
    }
    if(!baseline.kicad||sourceReview||importInProgress.current)return;
    if(!isTauri())return;
    importInProgress.current=true;
    try{
      const path=await open({title:'Locate KiCad project',
        multiple:false,directory:false,
        defaultPath:baseline.kicad.sourcePath,
        filters:[{name:'KiCad Project',extensions:['kicad_pro']}]});
      if(typeof path!=='string'||path===baseline.kicad.sourcePath)return;
      const loading=beginLoading('Checking linked KiCad source',{priority:25,blocking:true});
      try{
        const refreshed=await invoke<KiCadImport>('import_kicad_project',{path});
        if(useEditor.getState().document!==baseline){
          setNotice('Circuit changed while relinking KiCad. Try again.');
          return;
        }
        const diff=compareKiCadSources(baseline.kicad,refreshed,baseline);
        if(diff.changes.length){
          setSourceReview({baseline,refreshed,diff});
          setModelSettingsOpen(false);
        }else if(useEditor.getState().applyKiCadRefresh(refreshed)){
          setNotice('KiCad source relocated. Physical circuit preserved.');
        }
      }finally{loading.finish();}
    }catch(error){
      reportAppEvent('ERROR','kicad-relink',error);
      setNotice('Unable to locate KiCad source: '+String(error));
    }finally{importInProgress.current=false;}
  },[setNotice,sourceReview]);

  const acceptKiCadChanges=useCallback((resolvedConflictIds:string[])=>{
    if(!sourceReview)return;
    if(useEditor.getState().document!==sourceReview.baseline){
      setNotice('Circuit changed since the KiCad review started. Check again.');
      setSourceReview(null);
      return;
    }
    if(useEditor.getState().applyKiCadRefresh(sourceReview.refreshed,resolvedConflictIds))
      setSourceReview(null);
  },[sourceReview,setNotice]);

  const runCommand = useCallback((command: CommandId) => {
    // macOS native menus and indirect dispatch obey the same rule as the UI.
    if (!commandAllowedInBuildGuide(command,guideOpen)) return;
    const state = useEditor.getState();
    const editingCommand=['wire','cut-wire','pencil-wire','strip-wire','bridge-wire','delete-wire-tool',
      'move-component',
      'edit-wire','bend-wire','delete-wire','unplace-component'] as CommandId[];
    if(routePreview&&!routeApplied&&!bypassRouteConfirmationRef.current&&editingCommand.includes(command)){
      setRouteCommandConfirm(command);
      return;
    }
    switch (command) {
      case 'select':
        if(state.editSession)state.setNotice('Accept or discard the active editing mode first.');
        else state.finishWire();
        break;
      case 'wire': state.setTool('wire'); break;
      case 'cut-wire': state.toggleWireCutMode();setActiveTab('assembly');break;
      case 'pencil-wire': state.toggleWireVertexMode();setActiveTab('assembly');break;
      case 'delete-wire-tool': state.toggleWireDeleteMode();setActiveTab('assembly');break;
      case 'strip-wire': state.toggleWireStripMode();setActiveTab('assembly');break;
      case 'bridge-wire': state.toggleWireBridgeMode();setActiveTab('assembly');break;
      case 'move-component':
        state.armMoveTarget();
        setActiveTab('assembly');
        break;
      case 'unplace-component':
        if(state.selectedComponentIds.length>1)requestBulkUnplace();
        else if (state.selectedComponentId && state.document.placements?.some(
          placement=>placement.componentId===state.selectedComponentId && !placement.locked))
          requestUnplace(state.selectedComponentId);
        break;
      case 'finish-wire':
        if(state.editSession?.kind==='wire')state.acceptEditSession();
        else state.finishCurrentWire();
        break;
      case 'edit-wire':
        if(state.selectedWireId){
          setInspectorOpen(true);setActiveTab('assembly');
          state.selectWire(state.selectedWireId,state.selectedWireSegmentIndex??0);
        }else setNotice('Select a physical wire to edit its segments.');
        break;
      case 'bend-wire':
        if(state.selectedWireId){
          if(state.selectedWireSegmentIndex===null)
            state.selectWire(state.selectedWireId,0);
          useEditor.getState().insertSelectedWireBend();
          setInspectorOpen(true);
        }else setNotice('Select a physical wire first.');
        break;
      case 'junction':
        if(state.selectedWireId){
          setInspectorOpen(true);setActiveTab('assembly');
          setNotice('Use Solder taps in the wire properties to select an explicit conductor crossing.');
        }else setNotice('Select a wire to inspect available solder crossings.');
        break;
      case 'highlight-net':
        if(state.selectedWireId||state.selectedComponentId){
          setInspectorOpen(true);setActiveTab('assembly');
        }else setNotice('Select a physical wire or placed KiCad component to trace connections.');
        break;
      case 'delete-wire':
        if(state.selectedWireIds.length>1&&!state.selectedComponentId&&!state.selectedNetId&&
          !state.selectedHole&&!state.boardSelectionActive&&!state.assemblySelected)
          state.deleteSelectedWires();
        else if(state.selectedWireId)state.deleteWire(state.selectedWireId);
        else if(state.selectedWireIds.length===1)state.deleteSelectedWires();
        break;
      case 'open': void requestDocumentAction('open'); break;
      case 'save': void runNative(saveAssembly); break;
      case 'save-as': void runNative(()=>saveAssembly(true)); break;
      case 'refresh-kicad': void refreshKiCad(); break;
      case 'new': void requestDocumentAction('new'); break;
      case 'board-library': setBoardLibraryTargetId(null);setBoardLibraryOpen(true); break;
      case 'place-all': openPlaceAll(); break;
      case 'select-all-components': state.selectAllComponents();setActiveTab('assembly');break;
      case 'select-all-wires': state.selectAllWires();setActiveTab('assembly');break;
      case 'resolve-footprints':
        if (state.document.kicad?.missingFootprints?.length) setRepairDialogOpen(true);
        else setNotice('There are no unresolved footprints in this circuit.');
        break;
      case 'application-log': setAppLogOpen(true); break;
      case 'manage-models':
        setSettingsInitialPage('models');setModelSettingsOpen(true);break;
      case 'settings':
        setSettingsInitialPage('display');setModelSettingsOpen(true);break;
      case 'navigation-auto': setNavigationPreference('auto'); break;
      case 'navigation-mouse': setNavigationPreference('mouse'); break;
      case 'navigation-trackpad': setNavigationPreference('trackpad'); break;
      case 'view-3d-model':
        if (state.selectedComponentId) {
          setModelPreviewInitialTab('model');
          setModelPreviewId(state.selectedComponentId);
        }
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
      case 'toggle-grid': toggleLayer('grid'); break;
      case 'toggle-browser': setBrowserOpen((value) => !value); break;
      case 'toggle-inspector': setInspectorOpen((value) => !value); break;
      case 'open-palette': setPaletteQuery(''); setPaletteOpen(true); break;
      case 'help': setHelpOpen((value) => !value); break;
      case 'about': setAboutOpen(true); break;
      default: break; // Planned commands remain disabled in the UI.
    }
    state.setShortcutOpen(false);
  }, [runNative, requestDocumentAction, toggleLayer,requestUnplace,requestBulkUnplace,
    openPlaceAll,refreshKiCad,routePreview,routeApplied,guideOpen]);

  // macOS global application menu forwards commands to the same editor actions
  // used by the Windows in-window menus.
  useEffect(()=>{
    if(!isTauri()||!/mac/i.test(navigator.platform))return;
    let live=true,unlisten:(()=>void)|null=null;
    void listen<string>('protobo:native-menu',event=>{
      if(!live)return;
      if(event.payload==='recent-more'){setRecentProjectsOpen(true);return;}
      const item=event.payload.match(/^recent-item-(\d+)$/);
      if(item){
        const project=loadRecentProjects()[Number(item[1])];
        if(project)void openRecentProject(project.path);
        return;
      }
      runCommand(event.payload as CommandId);
    }).then(dispose=>{if(live)unlisten=dispose;else dispose();})
      .catch(error=>reportAppEvent('WARN','macos-menu-listener',error));
    return()=>{live=false;unlisten?.();};
  },[runCommand,openRecentProject]);

  useEffect(()=>{
    if(!isTauri()||!/mac/i.test(navigator.platform))return;
    void invoke('set_macos_recent_menu',{
      names:recentProjects.slice(0,5).map(project=>project.name),
    }).catch(error=>reportAppEvent('WARN','macos-recent-menu',error));
  },[recentProjects]);

  /** Escape from an active tool is separate from discarding its edit session.
   * Warn only if the document changed since this session began. */
  const requestDiscardEditSession=useCallback(()=>{
    const state=useEditor.getState();
    if(!state.editSession)return;
    if(state.wireHandleDragging||state.placementGesture){
      state.discardEditSession();
      return;
    }
    if(requiresDiscardConfirmation(
      state.editSession.document,state.document,skipDiscardEditConfirmation()))
      setDiscardDialogOpen(true);
    else state.discardEditSession();
  },[]);
  const confirmDiscardEditSession=useCallback((dontAskAgain:boolean)=>{
    if(dontAskAgain)rememberSkipDiscardEditConfirmation();
    setDiscardDialogOpen(false);
    useEditor.getState().discardEditSession();
  },[]);

  const runContextAction=useCallback((id:string)=>{
    const state=useEditor.getState();
    if(id==='accept-edit'){state.acceptEditSession();return;}
    if(id==='discard-edit'){requestDiscardEditSession();return;}
    if(id==='toggle-lock'){
      const p=state.document.placements?.find(x=>x.componentId===state.selectedComponentId);
      if(p)state.setSelectedPlacementLocked(!p.locked);
      return;
    }
    if(id==='place-selected'){state.placeComponents(state.selectedComponentIds);return;}
    if(id==='flip-selected'){
      if(state.selectedComponentIds.length>1)state.flipSelectedGroup();
      else if(state.selectedComponentIds.length===1)state.flipSelectedComponent();
      return;
    }
    if(id==='group-flip'){state.flipSelectedGroup();return;}
    if(id==='rotate-board'){
      if(!state.rotateBoard(state.selectedBoardId))
        state.setNotice('Cannot rotate an occupied or joined board.');
      return;
    }
    if(id==='rename-assembly'||id==='rename-board'){
      if(id==='rename-assembly')state.selectAssembly();
      setInspectorOpen(true);
      window.requestAnimationFrame(()=>{
        document.querySelector<HTMLInputElement>(
          id==='rename-assembly'?'[aria-label="Project name"]':'[aria-label="Board name"]'
        )?.focus();
      });
      return;
    }
    runCommand(id as CommandId);
  },[runCommand,requestDiscardEditSession]);

  const performContextualW=useCallback((confirmed=false)=>{
    if(routePreview&&!routeApplied&&!confirmed){
      setRouteCommandConfirm('contextual-w');
      return;
    }
          const state=useEditor.getState();
          const action=contextualWCommand(selectionTarget(state));
          if(action==='move-component' && !canMoveSelection(
            state.selectedComponentIds,state.document.placements??[])){
            state.setNotice('Select only unlocked, placed components or footprints to move.');
          }else if(action==='move-component'){
            // W acts on the selection directly, unlike the pick-first Move button.
            state.setTool('move');
            setActiveTab('assembly');
          }else if(action==='start-wire'){
            const hole=state.selectedHole;
            if(hole){
              const primary=state.document.boardInstances?.[0]?.id??'board-primary';
              const board=hole.boardId??primary;
              const face=hole.side??'top';
              const anchored=state.document.wires.some(w=>
                (w.start.boardId===board&&w.start.face===face&&
                  w.start.hole.column===hole.column&&w.start.hole.row===hole.row)||
                (w.end.kind==='connected'&&w.end.anchor.boardId===board&&
                  w.end.anchor.face===face&&w.end.anchor.hole.column===hole.column&&
                  w.end.anchor.hole.row===hole.row));
              if(anchored){
                if(state.tool!=='wire')state.setTool('wire');
                useEditor.getState().requestWireAtHole(hole);
              }else if(state.activeWireId)state.connectActiveWire(hole);
              else if(state.tool==='wire')state.startWire(hole);
              else state.setTool('wire');
            }else state.setTool('wire');
            setActiveTab('assembly');
          }else if(action)runCommand(action);
  },[routePreview,runCommand,routeApplied]);


  useEffect(() => {
    function onKeyboard(event: KeyboardEvent) {
      if(guidePlan){
        if (guideStage==='assembly' && (event.key==='ArrowLeft'||event.key==='ArrowRight') &&
            !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
            !(event.target instanceof HTMLElement &&
              event.target.closest('input,select,textarea,[contenteditable],button,[role="combobox"],[role="listbox"]'))) {
          event.preventDefault();
          const direction = event.key==='ArrowLeft' ? -1 : 1;
          moveGuideStep(direction);
        }
        return;
      }
      if(startupOpen) return; // The startup gate cannot be dismissed by keyboard.
      if(sourceReview){
        if(event.key==='Escape'){event.preventDefault();setSourceReview(null);}
        return;
      }
      if(saveMergeReview){
        if(event.key==='Escape')closeSaveMergeReview(false);
        else if(event.key==='ArrowRight'||event.key==='ArrowLeft'){
          const direction=event.key==='ArrowRight'?1:-1;
          useEditor.getState().setSaveMergeReview({
            ...saveMergeReview,
            activeIndex:(saveMergeReview.activeIndex+direction+
              saveMergeReview.vertices.length)%saveMergeReview.vertices.length,
          });
        }
        event.preventDefault();
        return;
      }
      if(discardDialogOpen){
        if(event.key==='Escape'){
          event.preventDefault();
          setDiscardDialogOpen(false);
        }
        return;
      }
      if (pendingUnplaceId||pendingBulkUnplaceIds.length) {
        if (event.key==='Escape'){
          setPendingUnplaceId(null);
          setPendingBulkUnplaceIds([]);
        }
        return;
      }
      if (recentProjectsOpen){
        if(event.key==='Escape'){event.preventDefault();setRecentProjectsOpen(false);}
        return;
      }
      if (modelSettingsOpen || modelPreviewId || repairDialogOpen || appLogOpen || boardLibraryOpen || placeAllOpen) {
        if (event.key === 'Escape') {
          if (modelPreviewId) setModelPreviewId(null);
          else if (placeAllOpen) setPlaceAllOpen(false);
          else if (boardLibraryOpen) setBoardLibraryOpen(false);
          else if (appLogOpen) setAppLogOpen(false);
          else if (repairDialogOpen) setRepairDialogOpen(false);
          else setModelSettingsOpen(false);
        }
        return;
      }
      const input = event.target instanceof HTMLElement &&
        (event.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName));
      const key = event.key.toLowerCase();

      if (event.key === 'Escape') {
        if (useEditor.getState().placementGesture) {
          browserDragRef.current=null;
          useEditor.getState().cancelPlacementGesture();
          event.preventDefault();
          return;
        }
        if (componentMenu || contextMenu) {
          setComponentMenu(null);
          setContextMenu(null);
          return;
        }
        setPaletteOpen(false);
        setContextMenu(null);
        setComponentMenu(null);
        setHelpOpen(false);
        const editor=useEditor.getState();
        event.preventDefault();
        if(editor.shortcutOpen){editor.setShortcutOpen(false);return;}
        // First Escape leaves the currently armed Pliers/Bend/Strip/Bridge tool.
        // Second Escape asks to discard a dirty editing session.
        if(editor.tool==='wire'&&editor.wireDeleteMode){editor.toggleWireDeleteMode();return;}
        if(editor.tool==='wire'&&editor.wireVertexMode){
          editor.cancelWireVertexMode();
          return;
        }
        if(editor.tool==='wire'&&editor.wireStripMode){
          editor.toggleWireStripMode();return;
        }
        if(editor.tool==='wire'&&editor.wireBridgeMode){
          editor.toggleWireBridgeMode();return;
        }
        if(editor.tool==='wire'&&editor.wireCutMode){
          editor.cancelWireCut();
          return;
        }
        if(editor.editSession)requestDiscardEditSession();
        else editor.finishWire();
        return;
      }
      if (input || paletteOpen) return;
      if ((event.ctrlKey||event.metaKey) && !event.altKey && key==='a') {
        event.preventDefault();
        useEditor.getState().selectAllComponents();
        return;
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey && event.code === 'Space') {
        event.preventDefault();
        const editor=useEditor.getState();
        if(editor.editSession)editor.acceptEditSession();
        else editor.clearSelection();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && key === 'z') {
        event.preventDefault();
        runCommand(event.shiftKey ? 'redo' : 'undo');
      } else if ((event.ctrlKey || event.metaKey) && key === 'y') {
        event.preventDefault(); runCommand('redo');
      } else if ((event.ctrlKey || event.metaKey) && key === 's') {
        event.preventDefault(); runCommand(event.shiftKey?'save-as':'save');
      } else if ((event.ctrlKey || event.metaKey) && key === 'o') {
        event.preventDefault(); runCommand('open');
      } else if ((event.ctrlKey || event.metaKey) && key === 'n') {
        event.preventDefault(); runCommand('new');
      } else if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        if (key === 'w') {
          event.preventDefault();
          performContextualW();
        }
        if (key === 's') {
          event.preventDefault();
          setShortcutPosition({...lastPointer.current});
          useEditor.getState().setShortcutOpen(!useEditor.getState().shortcutOpen);
        }
        if (event.key === 'Delete' || event.key === 'Backspace') {
          const state=useEditor.getState();
          if(state.selectedComponentIds.length>1){
            event.preventDefault();
            requestBulkUnplace();
          } else if (state.selectedComponentId && state.document.placements?.some(
            placement=>placement.componentId===state.selectedComponentId && !placement.locked)) {
            event.preventDefault();
            requestUnplace(state.selectedComponentId);
          } else if (state.selectedWireId||
            (state.selectedWireIds.length&&!state.selectedNetId&&!state.selectedHole&&
              !state.boardSelectionActive&&!state.assemblySelected)) {
            event.preventDefault();
            runCommand('delete-wire');
          } else if(state.boardSelectionActive) {
            event.preventDefault();
            state.removeBoard(state.selectedBoardId);
          }
        }
      }
    }
    window.addEventListener('keydown', onKeyboard);
    return () => window.removeEventListener('keydown', onKeyboard);
  }, [paletteOpen, runCommand, recentProjectsOpen, modelSettingsOpen, modelPreviewId,
    repairDialogOpen, appLogOpen, boardLibraryOpen, placeAllOpen, componentMenu, contextMenu,
    pendingUnplaceId,pendingBulkUnplaceIds,requestUnplace,requestBulkUnplace,
    startupOpen,saveMergeReview,sourceReview,discardDialogOpen,requestDiscardEditSession,
    performContextualW,guidePlan,guideStage,moveGuideStep]);

  const browserStyle = useMemo(() => ({ width: browserWidth }), [browserWidth]);
  const inspectorStyle = useMemo(() => ({ width: inspectorWidth }), [inspectorWidth]);

  return (
    <div className={startupOpen?"cad-app startup-active":"cad-app"}>
      <CustomTooltipLayer/>
      {startupOpen && <StartupDialog
        busy={startupBusy} error={startupError} recoveries={recoveries}
        onNew={()=>{void startNewProject();}}
        onOpen={()=>{void startExistingProject();}}
        onRestore={id=>{void restoreRecovery(id);}}
        onDiscard={id=>{void discardRecovery(id);}}
        recentProjects={recentProjects} onOpenRecent={path=>{void openRecentProject(path);}}
        onSeeMore={()=>setRecentProjectsOpen(true)}/>}
      {recentProjectsOpen&&<RecentProjectsDialog projects={recentProjects}
        onClose={()=>setRecentProjectsOpen(false)}
        onOpen={path=>{void openRecentProject(path);}}/>}
      <Header onCommand={runCommand} showGrid={showGrid} browserOpen={browserOpen}
        inspectorOpen={inspectorOpen} navigationPreference={navigationPreference}
        navigationInput={navigationInput} startup={startupOpen}
        recents={recentProjects} onOpenRecent={path=>{void openRecentProject(path);}}
        onSeeMore={()=>setRecentProjectsOpen(true)} guideReadOnly={guideOpen}/>
      <CommandStrip onCommand={runCommand} guideReadOnly={guideOpen} />
      <div className="work-area">
        {browserOpen && (
          <>
            <div className="browser-column" style={browserStyle}>
              {guideOpen ? <section className="browser-panel" aria-label="Build Guide tasks">
                <h2 className="panel-heading">Build Guide</h2>
                  {guideStarted && <div className="build-guide-pinned"><button type="button"
                    className="build-guide-access-entry" aria-current={guideStage === 'access' ? 'step' : undefined}
                    onClick={() => {
                      setPlayback({operationId:'',time:0,playing:false});
                      setAutoPlayStep(null);
                      if (!guideReviewOpen) setCameraCommand(previous => ({preset:'isometric', revision:previous.revision+1}));
                      setGuideStage('access');
                    }}>
                    <span className={sanityChecked?'guide-check done':'guide-check'} aria-hidden="true">{sanityChecked?'✓':'!'}</span>
                    <Scan size={14} aria-hidden="true" /> Sanity Check
                  </button>
                  <button type="button" className="build-guide-access-entry"
                    aria-current={guideStage==='reference' ? 'step' : undefined}
                    onClick={()=>{
                      setFindingId(null);
                      setAutoPlayStep(null);
                      setPlayback({operationId:'',time:0,playing:false});
                      setCameraViewSide('component');
                      setCameraCommand(previous=>({preset:'isometric',revision:previous.revision+1}));
                      setGuideStage('reference');
                    }}>
                    <span className={guideReferenceMarked?'guide-check done':'guide-check'} aria-hidden="true">{guideReferenceMarked?'✓':'!'}</span>
                    <Highlighter size={14} aria-hidden="true" /> Mark the board
                  </button>
                  <button className="build-guide-access-entry" type="button"
                    aria-current={placementPreviewOpen ? 'step' : undefined} onClick={()=>{
                      setAutoPlayStep(null);
                      setPlayback(previous=>({...previous,playing:false}));
                      setGuideStage('placement-pdf');
                    }}>
                    <Ruler size={14} aria-hidden="true" /> Placement PDF
                  </button></div>}
                <div className="browser-scroll build-guide-task-list">
                  {guideStarted && guidePlan && guideSidebar.groups.map(({run, number, occurrence, total})=>{
                    const net = run[0].wire;
                    const ids = net?.netId ? guideSidebar.progress.get(net.netId) : undefined;
                    const percent = ids?.size
                      ? Math.floor(100 * [...ids].filter(id => completedGuideSteps.has(id)).length / ids.size) : 0;
                    const rows = run.map(({task, wire})=>{
                    const complete=task.operationIds.length>0 && task.operationIds.every(id=>completedGuideSteps.has(id));
                    const isBridge=wire?.wire.solderBridgeStart != null;
                    const installs=guidePlan.operations.some(operation=>
                      operation.taskId===task.id && operation.kind==='install-wires');
                    const action=isBridge ? 'Solder Bridge' : installs ? 'Install Wire' : 'Prepare Wire';
                    const Icon=isBridge ? GitMerge : installs ? Cable : Scissors;
                    const index=guidePlan.operations.findIndex(operation=>operation.taskId===task.id);
                    const endpointLabel = (endpoint: NonNullable<NonNullable<typeof wire>['end']>) =>
                      wire?.netId && endpoint.pins.length === 0 &&
                        guideSidebar.bridgePads.get(wire.netId)?.has(endpoint.faceKey)
                        ? `${wire.netName} Bridge` : endpoint.displayLabel;
                    return <button key={task.id} type="button" disabled={index<0 || !guideReferenceMarked}
                      aria-current={guideStage==='assembly' && guideOperation?.taskId===task.id?'step':undefined}
                      onClick={()=>{
                        setFindingId(null);
                        setGuideStage('assembly');
                        const skip=skipWireDemos && isWirePreparationKind(guidePlan.operations[index]?.kind);
                        setAutoPlayStep(null);
                        setPlayback({operationId:'',time:0,playing:false});
                        setFinishedWireOpen(skip);
                        setGuideStep(skip ? lastWirePreparationStep(guidePlan.operations,task.id) : index);
                        setGuideSelection(value=>value+1);
                        setInspectorOpen(true);
                      }}><span className={complete?'guide-check done':'guide-check'} aria-label={complete?'Complete':'Needs attention'}>
                        {complete?'✓':'!'}</span>{wire ? <span className="build-guide-wire-task">
                          <span className="build-guide-wire-action"><Icon size={14} aria-hidden="true" />{action}</span>
                          <span>{endpointLabel(wire.bridgeStart ?? wire.start)} → {wire.end ? endpointLabel(wire.end) : 'Open end'}</span>
                        </span> : task.label}</button>;
                    });
                    const isComponentRun = run[0].task.kind === 'component';
                    const componentPercent = isComponentRun ? Math.floor(100 * run.filter(({task})=>
                      task.operationIds.length > 0 && task.operationIds.every(id=>completedGuideSteps.has(id))
                    ).length / run.length) : 0;
                    if (!net?.netId && !isComponentRun) return rows;
                    const runId = run[0].task.id;
                    const collapsed = collapsedGuideRuns.has(runId);
                    const Chevron = collapsed ? ChevronRight : ChevronDown;
                    return <div key={runId} role="group" aria-label={isComponentRun ? "Place components" : `${net?.netName}, group ${number}`}
                      className="build-guide-net-run" style={{borderColor: net?.color}}>
                      <button type="button" className="build-guide-net-heading" aria-expanded={!collapsed}
                        onClick={() => setCollapsedGuideRuns(previous => {
                          const next = new Set(previous);
                          if (next.has(runId)) next.delete(runId);
                          else next.add(runId);
                          return next;
                        })}>
                        <Chevron size={12} aria-hidden="true" />
                        {isComponentRun ? <><CircuitBoard size={14} aria-hidden="true" /><span>Place components</span>
                          <span className="build-guide-net-progress" title="Component tasks marked complete">{componentPercent}%</span></> : <>
                          <span>{number}.</span>
                          <span className="build-guide-net-swatch" style={{backgroundColor: net?.color}} aria-hidden="true" />
                          <span>{net?.netName}</span>
                          <span className="build-guide-net-progress" title="Progress across all steps on this net">{percent}%</span>
                        </>}
                      </button>
                      {!collapsed && rows}
                      {!isComponentRun && <span className="build-guide-net-occurrence" style={{borderColor: net?.color}}
                        aria-label={occurrence === total && percent === 100 ? undefined : `Section ${occurrence} of ${total} for ${net?.netName}`}>
                        {occurrence === total && percent === 100 ? 'Completed' : `${occurrence}/${total}`}
                      </span>}
                    </div>;
                  })}
                </div>
              </section> : <>
              <div className="manager-tabs" role="tablist" aria-label="Editor managers">
                <button type="button" role="tab" aria-selected={managerTab==='circuit'}
                  className={managerTab==='circuit'?'manager-tab active':'manager-tab'}
                  onClick={()=>switchManager('circuit')}>
                  <CircuitBoard size={14}/> Circuit
                </button>
                <button type="button" role="tab" aria-selected={managerTab==='routing'}
                  className={managerTab==='routing'?'manager-tab active':'manager-tab'}
                  onClick={()=>switchManager('routing')}>
                  <GitBranch size={14}/> Routing
                </button>
              </div>
              {managerTab==='circuit'?<ProjectTree showBoard={showBoard} onToggleBoard={() => toggleLayer('board')}
                onAddBoard={()=>{setBoardLibraryTargetId(null);setBoardLibraryOpen(true);}}
                onPlaceAll={openPlaceAll}
                onBoardSelect={id=>{useEditor.getState().selectBoard(id);
                  if(useEditor.getState().editSession?.kind==='board-join')setActiveTab('assembly');}}
                onNetSelect={id=>{
                  useEditor.getState().selectNet(id);
                  if(useEditor.getState().selectedNetId===id){
                    setInspectorOpen(true);
                    setActiveTab('assembly');
                  }
                }}
                onPinLocate={(componentId,padNumber)=>{
                  useEditor.getState().locatePin(componentId,padNumber);
                  setActiveTab('assembly');
                  setInspectorOpen(true);
                }}
                onClose={() => setBrowserOpen(false)}
                focusComponent={browserFocus}
                onStartComponentDrag={beginBrowserDrag}
                onWireMenu={(id, x, y) => {
                  setComponentMenu(null);
                  setContextMenu({ id, x, y });
                }}
                onComponentMenu={(id, x, y) => {
                  setContextMenu(null);
                  setComponentMenu({ kind: 'component', id, x, y, source: 'browser' });
                }} />:<RoutingManagerPanel settings={routeSettings} onChange={setRouteSettings}
                  onGenerate={()=>startRouteGeneration()} busy={routeBusy}
                  progress={routeProgress} onCancel={cancelRouteGeneration}
                  nets={netsForBrowser(project).filter(n=>n.kind==='net').map(n=>n.id)}
                  missingModelCount={missingRouteModels}/>}</>}
            </div>
            <ResizeGrip direction="left" onResize={setBrowserWidth} />
          </>
        )}
        {!browserOpen && <button className="panel-edge-tab panel-edge-left"
          title="Expand circuit browser" aria-label="Expand circuit browser"
          onClick={() => setBrowserOpen(true)}><PanelLeftOpen size={18} /></button>}
        <section className="workspace-panel">
          <div className="document-tabs" aria-label="Workspace views">
            <div className="document-tab-list" role="tablist" aria-label="Workspace tabs">
              <button className={activeTab === 'assembly' ? 'document-tab active' : 'document-tab'}
                role="tab" aria-selected={activeTab === 'assembly'}
                onClick={() => setActiveTab('assembly')}><Box size={15} /> 3D Circuit</button>
              {kicad && <button className={activeTab === 'schematic' ? 'document-tab active' : 'document-tab'}
                role="tab" aria-selected={activeTab === 'schematic'}
                onClick={() => setActiveTab('schematic')}><CircuitBoard size={15} /> Schematic</button>}
              {<button type="button" role="tab" aria-selected={guideOpen}
                className={guideOpen ? 'document-tab active' : 'document-tab'}
                disabled={Boolean(editSession || placementGesture || routeBusy)}
                onClick={()=>{setBrowserOpen(true);setInspectorOpen(true);setActiveTab('build-guide');}}><Hammer size={15} /> Build Guide</button>}
            </div>
            {show3D && <div className="document-face-label"
              role="status" aria-live="off">
              <CameraFacingSideLabel/>
            </div>}
            <span className="document-tab-fill" />
            {show3D && <>
              <AssemblyViewControls settings={assemblyView} onToggleLayer={toggleLayer}
                onSetStyle={setDisplayStyle} disabled={placementPreviewOpen}/>
              <div className="document-camera-controls" role="group"
                aria-label="3D camera controls">
                <button type="button" className="document-camera-button"
                  disabled={placementPreviewOpen}
                  aria-label="Toggle perspective and orthographic projection"
                  aria-pressed={assemblyView.projection==='orthographic'}
                  title={assemblyView.projection==='perspective'
                    ?'Switch to orthographic projection':'Switch to perspective projection'}
                  onClick={()=>setAssemblyView(view=>({
                    ...view,projection:view.projection==='perspective'?'orthographic':'perspective',
                  }))}>
                  {assemblyView.projection==='perspective'?<Box size={17}/>:<Scan size={17}/>}
                </button>
                <button type="button" className="document-camera-button"
                  disabled={placementPreviewOpen}
                  aria-label={cameraViewSide==='component'?'View solder side':'View component side'}
                  aria-pressed={cameraViewSide==='solder'}
                  title={cameraViewSide==='component'?'Flip to solder side':'Flip to component side'}
                  onClick={()=>{setCameraCommand(command=>command.guideFrame ? {...command,guideFrame:undefined} : command);
                    setCameraViewSide(toggleCameraViewSide);}}>
                  <svg width="19" height="19" viewBox="0 0 24 24"
                    fill="none" stroke="currentColor" strokeWidth="1.8"
                    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="4" y="10.5" width="16" height="3" rx=".65"/>
                    {cameraViewSide==='component'
                      ?<path d="M12 9V3m-3 3 3-3 3 3"/>
                      :<path d="M12 15v6m-3-3 3 3 3-3"/>}
                  </svg>
                </button>
              </div>
            </>}
          </div>
          <div className="viewport-wrap">
            {/* Keep the GPU canvas mounted across Schematic tab changes. A hidden
                layer preserves camera, orbit focus and loaded 3D resources. */}
            <div className="assembly-viewport-layer"
              style={{visibility:show3D && !placementPreviewOpen?'visible':'hidden',
                pointerEvents:show3D && !placementPreviewOpen?'auto':'none'}}>
              <Workspace3D build={buildPreview} buildFinding={guideFinding}
                dimensionPart={componentPart || undefined}
                bridgePreview={guideStage==='assembly' && bridgeBoard && bridgeStartHole && bridgeEndHole && bridgePart
                  ? {id:bridgePart.wire.id,board:bridgeBoard,holes:[bridgeStartHole,bridgeEndHole],diameterMm:bridgePart.wire.diameterMm,
                    method:'solder-only',time:demoTime} : undefined}
                wirePreparation={guideStage==='assembly' && preparationKind && preparationKind!=='finished' && preparationPart
                  ? {part:preparationPart,kind:preparationKind,time:demoTime,bendVertex:guideOperation?.bendVertex}
                  : undefined}
                wireInsertion={guideStage==='assembly' && insertionReady && insertionIds && guidePlan
                  ? {source:guidePlan.source.wires,wireIds:insertionIds,time:demoTime,
                    clock:playback.operationId===operationId && playback.playing ? insertionClock : undefined} : undefined}
                solderTarget={guideStage==='assembly' && guideOperation?.kind==='solder' &&
                  guideJointBoard && guideJoint
                  ? {board:guideJointBoard,hole:guideJoint.hole,
                    showDimensions:!componentTask} : undefined}
                twistPreview={guideStage==='assembly' && twistReady && twistWires && activeJointKey
                  ? {wires:twistWires,jointKey:activeJointKey,time:demoTime} : undefined}
                assemblyDemoTime={guideStage==='assembly' && (demoReady || wireSolderDemo) ? demoTime : undefined}
                referenceReplay={referenceReplay} referenceMark={guideOpen
                  ? guideStage==='reference' ? 'animate' : guideReferenceMarked ? 'fixed' : undefined
                  : undefined} darkMode={isDarkTheme} visibility={assemblyView.visibility}
                displayStyle={assemblyView.style} projection={assemblyView.projection}
                viewSide={cameraViewSide} onFacingSideChange={setCameraFacingSide}
                cameraCommand={cameraCommand}
                navigationInput={navigationInput}
                onProjector={updateProjector}
                routePreview={managerTab==='routing'?routePreviewWires:undefined}
                onComponentMenu={(id, x, y) => {
                  setContextMenu(null);
                  setComponentMenu({ kind: 'component', id, x, y, source: 'viewport' });
                }} />
              {activeTab==='assembly'&&!buildPreview&&
                <Shortcuts onAction={runContextAction} position={shortcutPosition}/>}
            </div>
            {guideOpen && guideStage==='assembly' && finishedWireOpen && preparationPart &&
              <FinishedWireSketch key={preparationPart.wire.id} preparation={preparationPart.preparation} dimensions={finishedDimensions}/>}
            {kicad&&
              <div className="schematic-viewport-layer"
                style={{visibility:activeTab==='schematic'?'visible':'hidden',
                  pointerEvents:activeTab==='schematic'?'auto':'none'}}>
                <SchematicViewer source={kicad} selectedComponentId={selectedComponentId}
                  interactionLocked={Boolean(editSession)}
                  selectedComponentIds={selectedComponentIds}
                  focusRequest={schematicFocus}
                  onSelectComponent={(id,additive) => {
                    if(useEditor.getState().editSession)return;
                    if(additive)useEditor.getState().toggleComponentSelection(id);
                    else useEditor.getState().selectComponent(id);
                    setBrowserOpen(true);
                    setBrowserFocus(previous => ({ id, revision: (previous?.revision ?? 0) + 1 }));
                  }}
                  onComponentContextMenu={(id,x,y)=>{
                    const editor=useEditor.getState();
                    if(editor.editSession)return;
                    if(!(editor.selectedComponentIds.length>1&&
                      editor.selectedComponentIds.includes(id)))editor.selectComponent(id);
                    setContextMenu(null);
                    setComponentMenu({kind:'component',id,x,y,source:'schematic'});
                  }} />
              </div>}
            {activeTab==='assembly'&&!buildPreview&&pendingDisconnectHole&&disconnectCandidate&&
              <div className="wire-hole-action-popup" role="group"
                aria-label="Actions for the selected soldered hole"
                style={{left:Math.max(8,Math.min(window.innerWidth-130,lastPointer.current.x+9)),
                  top:Math.max(8,Math.min(window.innerHeight-55,lastPointer.current.y+9))}}>
                <button type="button" aria-label="Disconnect wire"
                  title="Disconnect this completed wire"
                  onPointerDown={event=>event.stopPropagation()}
                  onClick={()=>{
                    const editor=useEditor.getState();
                    if(editor.tool!=='wire'){
                      editor.setTool('wire');
                      const active=useEditor.getState();
                      if(active.tool!=='wire')return;
                      const wire=active.document.wires.find(w=>w.id===disconnectCandidate.id);
                      if(!wire)return;
                      const hole=pendingDisconnectHole;
                      const atStart=wire.start.boardId===(hole.boardId??'board-primary')&&
                        wire.start.face===(hole.side??'top')&&
                        wire.start.hole.column===hole.column&&wire.start.hole.row===hole.row;
                      active.selectWireVertex(wire.id,atStart?0:wire.points.length-1);
                    }
                    useEditor.getState().disconnectWireAtHole(disconnectCandidate.id);
                  }}>
                  <Unplug size={16}/>
                  <span>Disconnect</span>
                </button>
                <button type="button" title="Add a wire using a free cardinal approach, up to four per face"
                  onPointerDown={event=>event.stopPropagation()}
                  onClick={()=>{
                    const editor=useEditor.getState();
                    if(editor.tool!=='wire')editor.setTool('wire');
                    if(useEditor.getState().tool==='wire')
                      useEditor.getState().startWire(pendingDisconnectHole,true);
                  }}>
                  <Cable size={16}/><span>Add wire</span>
                </button>
              </div>}
            {placementPreviewOpen && <PlacementPdf sheets={placementPages}/>}
            {show3D&&!placementPreviewOpen&&!startupOpen&&<LoadingStatus/>}
            {!buildPreview&&editSession&&<div
              className="cad-mode-accept-controls"
              role="group" aria-label="Active editing mode controls">
              <span className="cad-mode-name">{editSession.kind==='board-join'
                ?'Edit boards':editSession.kind==='wire'?'Wire':'Move components'}</span>
              <button type="button" className="cad-mode-accept"
                title="Accept changes (Space)" aria-label="Accept editing changes"
                disabled={Boolean(placementGesture)}
                onClick={()=>useEditor.getState().acceptEditSession()}>
                <Check size={22} strokeWidth={3}/>
              </button>
              <button type="button" className="cad-mode-discard"
                title="Discard changes (Escape)" aria-label="Discard editing changes"
                onClick={()=>{browserDragRef.current=null;
                  requestDiscardEditSession();}}>
                <X size={22} strokeWidth={3}/>
              </button>
            </div>}
            {!buildPreview && placementGesture && activeTab === 'assembly' && <div
              className="placement-gesture-hud" role="status">
              <strong>{placementGesture.source === 'rotate' ? 'Rotate component' :
                placementGesture.source === 'move' ? 'Move component' :
                'Place component'}</strong>
              <span>{placementGesture.candidate
                ? 'Release to confirm · Esc to cancel'
                : 'Drag into workspace · Esc to cancel'}</span>
              {placementGesture.validation?.errors.map(error=>
                <div className="placement-issue" key={error}>{error}</div>)}
              {placementGesture.validation?.warnings.slice(0,3).map(warning=>
                <div className="placement-issue" key={warning}>{warning}</div>)}
              {(placementGesture.validation?.warnings.length??0)>3 &&
                <div className="placement-issue">
                  +{placementGesture.validation!.warnings.length-3} other placement warnings
                </div>}
            </div>}
            {notice && <div className="cad-toast" role="status">
              <span>{notice}</span>
              <button title="Dismiss message" onClick={() => setNotice(null)}><X size={14} /></button>
            </div>}
          </div>
          {guideOpen && guideStage==='reference' && <section className="build-guide-intro build-guide-reference" aria-label="Mark the component side">
            <h2>Mark the component side</h2>
            <p>Use a permanent marker to copy the dot shown on each board. Start with the dotted face up
              and the dot at the far corner to match the guide’s orientation.</p>
            <div className="build-guide-intro-actions">
            <button className="secondary-action" type="button" onClick={()=>setReferenceReplay(value=>value+1)}>Replay</button>
            <button className="primary-action" type="button" onClick={advanceGuide}>Continue</button>
            </div>
          </section>}
          {guideOpen && (guideReviewOpen || guideStage==='assembly') && guidePlan &&
            <div role="group" aria-label="Build Guide navigation" className="document-camera-controls build-guide-substep-controls">
            {(guideReviewOpen ? findingIndex >= 0 : currentChecklistIndex >= 0) &&
              <span className="build-guide-position-badge"
                aria-label={guideReviewOpen ? 'Sanity Check finding position' : 'Substep position'}>
                {guideReviewOpen ? `${findingIndex+1}/${guideFindings.length}` : `${currentChecklistIndex+1}/${checklistRows.length}`}
              </span>}
            <div className="build-guide-transport">
              <div className="build-guide-transport-side">
                <button className="document-camera-button" type="button" title="Previous step" aria-label="Previous step" disabled={guideReviewOpen || guideTaskIndex < 0} onClick={()=>moveGuideTask(-1)}>
                  <ChevronsLeft size={16} aria-hidden="true" />
                </button>

              </div>
              <div className="build-guide-playback" role="group" aria-label={guideReviewOpen ? "Sanity Check navigation" : "Substeps and animation playback"}>
                <button className="document-camera-button" type="button"
                  title={finishedWireOpen ? 'Finished wire is shown as a fitted sketch' : guideReviewOpen ? 'Focus finding' : 'Focus current step'}
                  aria-label={guideReviewOpen ? 'Focus finding' : 'Focus current step'}
                  disabled={guideReviewOpen ? guideFindings.length === 0 : !guideOperation || finishedWireOpen}
                  onClick={()=>{
                    if (guideReviewOpen) {
                      const finding = guideFinding ?? guideFindings[0];
                      if (finding) inspectFinding(finding);
                    } else setGuideFocusRequest(value=>value+1);
                  }}><Scan size={15} aria-hidden="true" /></button>
                <button className="document-camera-button" type="button"
                  title={guideReviewOpen ? 'Previous finding' : 'Previous substep'}
                  aria-label={guideReviewOpen ? 'Previous finding' : 'Previous substep'}
                  disabled={guideReviewOpen ? findingIndex <= 0 : currentChecklistIndex <= 0}
                  onClick={()=>{
                    if (guideReviewOpen) {
                      const finding = guideFindings[findingIndex - 1];
                      if (finding) inspectFinding(finding);
                    } else moveGuideStep(-1);
                  }}><ChevronLeft size={16} aria-hidden="true" /></button>
                <button className="document-camera-button" type="button" disabled={guideReviewOpen || !guideCanPlay} title={guidePlaying ? 'Pause' : 'Play'}
                  aria-label={guidePlaying ? 'Pause' : 'Play'} onClick={()=>{
                    setAutoPlayStep(null);
                    setPlayback({operationId,
                      time: insertionReady && guidePlaying ? insertionClock.current : demoTime >= 1 ? 0 : demoTime,
                      playing: !guidePlaying});
                  }}>
                  {guidePlaying ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
                </button>
                <button className="document-camera-button" type="button" disabled={guideReviewOpen || !guideCanPlay} title="Replay" aria-label="Replay" onClick={()=>{
                  setAutoPlayStep(null);
                  insertionClock.current=0;
                  setPlayback({operationId,time:0,playing:true});
                }}><RotateCcw size={15} aria-hidden="true" /></button>
                <input className="build-guide-scrubber" type="range" aria-label="Animation position"
                  disabled={guideReviewOpen || !guideCanPlay} min={0} max={1} step={0.01} value={!guideReviewOpen && guideCanPlay ? demoTime : 0}
                  style={{backgroundSize: `${!guideReviewOpen && guideCanPlay ? demoTime * 100 : 0}% 100%`}}
                  onChange={event=>{
                    setAutoPlayStep(null);
                    setPlayback({operationId,time:Number(event.target.value),playing:false});
                  }}/>
                <button className="document-camera-button" type="button"
                  title={guideReviewOpen ? 'Next finding' : 'Next substep'}
                  aria-label={guideReviewOpen ? 'Next finding' : 'Next substep'}
                  disabled={guideReviewOpen ? findingIndex + 1 >= guideFindings.length : (!canMoveGuideSubstep || currentChecklistIndex+1>=checklistRows.length)}
                  onClick={()=>{
                    if (guideReviewOpen) {
                      const finding = guideFindings[findingIndex + 1];
                      if (finding) inspectFinding(finding);
                    } else moveGuideStep(1);
                  }}><ChevronRight size={16} aria-hidden="true" /></button>
              </div>
              <div className="build-guide-transport-side">
                {!guideReviewOpen && preparationPart && <label className="build-guide-skip-wire">
                  <BuildGuideCheckbox checked={skipWireDemos}
                    onChange={event=>{
                      const skip=event.target.checked;
                      setSkipWireDemos(skip);
                      if (skip) openFinishedWire();
                    }}/>
                  Skip to finished wire
                </label>}
                <button className="document-camera-button" type="button" title={guideReviewOpen ? (guideReferenceMarked ? "Start assembly" : "Mark the board") : "Next step"}
                  aria-label={guideReviewOpen ? (guideReferenceMarked ? "Start assembly" : "Mark the board") : "Next step"}
                  disabled={guideReviewOpen ? guidePlan.tasks.length === 0 : guideTaskIndex < 0 || guideTaskIndex+1>=guidePlan.tasks.length}
                  onClick={()=>{
                    if (guideReviewOpen) {
                      setFindingId(null);
                      setCameraViewSide('component');
                      setCameraCommand(previous=>({preset:'isometric',revision:previous.revision+1}));
                      advanceGuide();
                    } else moveGuideTask(1);
                  }}><ChevronsRight size={16} aria-hidden="true" /></button>
              </div>
            </div>
            <div className="build-guide-detail-slot">
            {guideReviewOpen && guideFinding && <div className="build-guide-finding-details" aria-live="polite">
              <p>{guideFinding.message}</p>
              <div className="build-guide-transport-details">
                  {earlyWireChoice && <button className="secondary-action" type="button" disabled={guideSession.completedOperationIds.length>0} onClick={toggleEarlyWire}>
                    {earlyWireConfirmed?'Restore normal build order':'Install this wire before the component'}
                  </button>}
              </div>
            </div>}
            {!guideReviewOpen && <div className="build-guide-transport-details">
            {guideOperation?.kind==='install-wires' &&
              <p className="build-guide-solder-cue build-guide-solder-cue-wait">
                <img src="/solder-not-yet.svg" alt="" width={54} height={54}/> Do not solder yet
              </p>}
            {isSolderOperation &&
              <p className="build-guide-solder-cue build-guide-solder-cue-ready">
                <img src="/solder-allowed.svg" alt="" width={54} height={54}/> Solder now
              </p>}
            {nextSolder>=0 && nextSolder!==guideStep && <button className="secondary-action" type="button" onClick={()=>showGuideOperation(nextSolder,true)}>Go to ready solder step</button>}
            {guideOperation?.kind==='twist' && <span>Twist the exposed ends before placing the bundle.</span>}

            {preparationPart && finishedWireOpen && <div className="build-guide-wire-actions">
                  <button className="secondary-action" type="button" onClick={()=>{
                    if (!guidePlan) return;
                    setPlayback({operationId:'',time:0,playing:false});
                    setFinishedWireOpen(false);
                    setGuideStep(guidePlan.operations.findIndex(step=>step.taskId===activeTask?.id));
                  }}>Show preparation steps</button>
                </div>}
            </div>}
            </div>
          </div>}
        </section>
        {inspectorOpen && (
          <>
            <ResizeGrip direction="right" onResize={setInspectorWidth} />
            <div className="inspector-column" style={inspectorStyle}>
              {guideOpen ? <section className="inspector-panel" aria-label="Build Guide details">
                <div className="panel-heading">Build Guide details</div>
                <div className="inspector-scroll build-guide-details">
                {placementPreviewOpen && <>
                  <h2 className="build-guide-task-heading">Placement PDF</h2>
                  <p>This full-size template shows the board outline, hole grid, and where each component goes.</p>
                  <p>Choose the sheet for your board and side, then select <strong>Print</strong>. Use
                    <strong> Actual size (100%)</strong> instead of Fit to page. Measure between the outer
                    ticks of the printed ruler to confirm it spans 50 mm.</p>
                  <p>Lay the printout beside the board with the outlines and hole grids oriented the same way.
                    On the component side, match the printed dot to the dot you marked on the board.
                    Use the labeled outlines and highlighted holes to place each component.</p>
                  <p><strong>Save PDF</strong> saves all sheets if you want to print them later.</p>
                </>}
                {guideStage==='assembly' && Boolean(guidePlan?.blocked.length) && <div role="status" className="build-guide-warning">
                  <p>Some assembly operations need review:</p>
                  <ul>{guidePlan?.blocked.map((finding,index)=><li key={index}>{finding.reason}</li>)}</ul>
                </div>}
                {guideStage==='assembly' && activeTask && <>
                  <h2 className="build-guide-task-heading">{activeTask.label}</h2>
                  {!preparationKind && buildPreview &&
                    Object.values(buildPreview.unconfirmed).some(ids=>ids.size>0) &&
                    <p className="build-guide-warning">Yellow: unconfirmed work</p>}
                  <ol className="build-guide-step-list" aria-label="Task substeps">
                    {checklistRows.map((row,position)=>{
                      const active=position===currentChecklistIndex;
                      const checked=row.ids.every(id=>completedGuideSteps.has(id));
                      return <li key={row.key} className={active?'active':undefined}>
                        <span aria-hidden="true" className="guide-step-number">{position+1}.</span>
                        <BuildGuideCheckbox aria-label={`Mark substep ${position+1}, ${row.label}, complete`}
                          checked={checked} onChange={event=>{
                            const checked=event.target.checked;
                            setGuideSession(previous=>setBuildOperationsChecked(previous,row.ids,checked));
                          }}/>
                        <button type="button" aria-current={active?'step':undefined} onClick={()=>{
                          showGuideOperation(row.index,!row.finished);
                          if (row.finished) setFinishedWireOpen(true);
                        }}>
                          <span>{row.label}</span>
                          <span className="build-guide-step-detail">{row.detail}</span>
                        </button>
                      </li>;
                    })}
                  </ol>
                  {preparationPart && prepDetails && <div className="build-guide-current-details">
                    {preparationKind==='cut' && <p>Cut length: {formatMm(preparationPart.preparation.lengthMm)} mm</p>}
                    {preparationKind==='strip' && prepDetails.stripSpans.map(({startMm,endMm})=>
                      <p key={startMm}>Strip {formatMm(endMm-startMm)} mm {startMm===0?'at the start':
                        endMm===preparationPart.preparation.lengthMm?'at the far end':`from ${formatMm(startMm)} mm`}.</p>)}
                    {preparationKind==='mark' && <p>Mark {formatMm(prepDetails.markMm ?? 0)} mm from the starting tip.</p>}
                    {preparationKind==='bend' && prepDetails.bend && prepDetails.bendMeasurement &&
                      <p>{Number((prepDetails.bend.angleRad*180/Math.PI).toFixed(1))}° · {' '}
                        {formatMm(prepDetails.bendMeasurement.lengthMm)} mm from the {prepDetails.bendMeasurement.reference}</p>}
                    {finishedWireOpen && <table aria-label="Finished wire dimensions">
                      <thead><tr><th>To</th><th>Length</th><th>Angle</th></tr></thead>
                      <tbody>{finishedDimensions.map((dimension,index)=><tr key={dimension.vertex}>
                        <td>{dimension.angleDeg===null?'End tip':`Bend ${index+1}`}</td>
                        <td>{formatMm(dimension.lengthMm)} mm</td>
                        <td>{dimension.angleDeg===null?'':`${Number(dimension.angleDeg.toFixed(1))}°`}</td>
                      </tr>)}</tbody>
                    </table>}
                  </div>}
                </>}
                {guideStage==='access' && <><h2>Sanity Check</h2>
                  <p>Optional. Check off findings you’ve reviewed, or move on to Mark the board.</p>
                  {guideFindings.length > 0 ? <ol className="build-guide-step-list" aria-label="Sanity Check findings">
                    {guideFindings.map((finding, index) => <li key={finding.id} className={findingIndex===index?'active':undefined}>
                      <span className="guide-step-number" aria-hidden="true">{index+1}.</span>
                      <BuildGuideCheckbox checked={checkedFindings.has(finding.id)}
                        aria-label={`Mark finding ${index+1}, ${finding.title}, as reviewed`}
                        onChange={event=>{
                          const checked=event.target.checked;
                          setCheckedFindings(previous=>{
                            const next=new Set(previous);
                            if (checked) next.add(finding.id);
                            else next.delete(finding.id);
                            return next;
                          });
                        }}/>
                      <button type="button" ref={findingIndex===index ? selectedFindingRow : undefined}
                        aria-current={findingIndex===index ? 'step' : undefined} onClick={()=>inspectFinding(finding)}>
                        {finding.title}
                      </button>
                    </li>)}
                  </ol> : <p>No assembly concerns found</p>}
                </>}
                </div>
                {(guideStage==='assembly' || guideReviewOpen) && <div className="build-guide-inspector-actions">
                  {guideReviewOpen && guideFindings.length>0 && <button className="primary-action" type="button"
                    disabled={sanityChecked} onClick={()=>setCheckedFindings(new Set(guideFindings.map(finding=>finding.id)))}>
                    {sanityChecked ? 'Completed' : 'Mark all as complete'}
                  </button>}
                  {guideStage==='assembly' && activeTask && <button className="primary-action" type="button" onClick={completeActiveTask} disabled={taskComplete}>
                    {taskComplete ? 'Completed' : 'Mark all as complete'}
                  </button>}
                </div>}
              </section> : managerTab==='circuit'?<Inspector
                onCollapse={()=>setInspectorOpen(false)}
                onChangeBoard={id=>{setBoardLibraryTargetId(id);setBoardLibraryOpen(true);}}
                onRotateBoard={id=>{
                  if(!useEditor.getState().rotateBoard(id))
                    setNotice('Move or unplace components and disconnect joined boards before rotating this board.');
                }}/>:<RoutingResultsPanel candidates={rankedRouteCandidates}
                  selectedId={routeSelectedId} appliedId={routeApplied?.candidateId??null}
                  onSelect={selectRoute} onDelete={removeRoute}
                  onCollapse={()=>setInspectorOpen(false)}
                  onApply={applySelectedRoute} onGenerate={()=>startRouteGeneration()}
                  onAddBudget={()=>startRouteGeneration(true)}
                  canAddBudget={Boolean(isTauri()&&routeRun?.key===routeKey&&!routeBusy&&
                    !routeApplied&&!rankedRouteCandidates.some(c=>c.stats.unrouted===0))}
                  budgetSeconds={routeSettings.budgetSeconds}
                  busy={routeBusy} reason={routeRun?.reason??null}
                  progress={routeProgress}/>}
            </div>
          </>
        )}
        {!inspectorOpen && <button className="panel-edge-tab panel-edge-right"
          title="Expand properties inspector" aria-label="Expand properties inspector"
          onClick={() => setInspectorOpen(true)}><PanelRightOpen size={18} /></button>}
        {guideOpen && (guideReviewOpen || guideStage==='assembly') && !guideOrientationSeen &&
          <BuildGuideTour step={guideTourStep} onStep={step=>{
            setGuideTourStep(step);
            setAutoPlayStep(null);
            setPlayback(previous=>({...previous,playing:false}));
            setGuideStage(step<2 || !guideOperation ? 'access' : 'assembly');
          }} onFinish={()=>{
            setGuideOrientationSeen(true);
            try { window.localStorage.setItem(BUILD_GUIDE_TOUR_SEEN_KEY,'true'); }
            catch { /* Keep the tour dismissed for this session if storage is unavailable. */ }
            setAutoPlayStep(null);
            setPlayback(previous=>({...previous,playing:false}));
            setCameraViewSide('component');
            setCameraCommand(previous=>({preset:'isometric',revision:previous.revision+1}));
            setGuideStage('access');
          }}/>}
        {guideOpen && guideStage==='terms' && <div className="build-guide-ack-overlay">
            <section className="build-guide-intro build-guide-ack-card" role="dialog" aria-labelledby="build-guide-ack-title">
            <h2 id="build-guide-ack-title">Before you build</h2>
            <p>EddyCraft shows the intended assembly and flags potential clearance issues. Check that your
              actual parts fit, that you can reach the solder joints, and that the finished circuit is wired
              correctly before applying power.</p>
            <p>This acknowledgement does not affect your statutory rights.</p>
            <div className="build-guide-intro-actions">
            <label><BuildGuideCheckbox checked={guideTermsAccepted}
              onChange={event=>setGuideTermsAccepted(event.target.checked)}/> I understand</label>
            <button className="primary-action" type="button" disabled={!guideTermsAccepted} onClick={()=>{
              setCameraViewSide('component');
              setCameraCommand(previous=>({preset:'isometric', revision:previous.revision+1}));
              advanceGuide();
            }}>Continue</button>
            </div>
            </section>
          </div>}
      </div>
      {reroutePrompt&&<div className="route-confirm-backdrop" role="presentation"
        onPointerDown={event=>event.stopPropagation()}>
        <section role="dialog" aria-modal="true" aria-labelledby="reroute-title" className="route-confirm-card">
          <h3 id="reroute-title">All connections are routed</h3>
          <p>Remove all wires and solder bridges. You can undo the deletion.</p>
          <div className="route-confirm-actions">
            <button type="button" onClick={()=>setReroutePrompt(false)}>Cancel</button>
            <button type="button" className="route-delete-all"
              onClick={()=>{
                if(useEditor.getState().clearAllWires()){
                  setReroutePrompt(false);
                  setRouteRun(null);
                  setRouteOnDisk(false);
                  setRouteApplied(null);
                  setRouteSelectedId(null);
                }else setNotice('Accept or discard the active edit mode before clearing all wires.');
              }}>Delete all wires</button>
          </div>
        </section>
      </div>}
      {routeSwitchConfirm&&<div className="route-confirm-backdrop"
        role="presentation" onPointerDown={event=>event.stopPropagation()}>
        <section role="dialog" aria-modal="true" aria-labelledby="route-switch-title"
          className="route-confirm-card">
          <h3 id="route-switch-title">Replace applied routing solution?</h3>
          <p>The selected alternative replaces only the previously applied
            autorouter wires. Independently placed wires are kept.
            You can undo the replacement.</p>
          <div className="route-confirm-actions">
            <button type="button" onClick={()=>{
              setRouteSelectedId(routeApplied?.candidateId??null);
              setRouteSwitchConfirm(null);
            }}>Cancel</button>
            <button type="button" className="route-primary"
              onClick={applySelectedRoute}>Replace with selected solution</button>
          </div>
        </section>
      </div>}
      {routeCommandConfirm&&routePreview&&<div className="route-confirm-backdrop"
        role="presentation" onPointerDown={event=>event.stopPropagation()}>
        <section role="dialog" aria-modal="true" aria-labelledby="route-confirm-title"
          className="route-confirm-card">
          <h3 id="route-confirm-title">Apply routing before editing?</h3>
          <p>The selected autorouting solution is currently a preview.
            Apply it to the circuit before using manual editing tools.</p>
          <p>Other solutions remain cached while compatible with the circuit geometry.</p>
          <div className="route-confirm-actions">
            <button type="button" onClick={()=>setRouteCommandConfirm(null)}>Cancel</button>
            <button type="button" className="route-primary" onClick={()=>{
              const command=routeCommandConfirm;
              if(applySelectedRoute()){
                setRouteCommandConfirm(null);
                bypassRouteConfirmationRef.current=true;
                try{
                  if(command==='contextual-w')performContextualW(true);
                  else runCommand(command);
                }finally{bypassRouteConfirmationRef.current=false;}
              }
            }}>Apply and edit</button>
          </div>
        </section>
      </div>}
      <DiagnosticsStatusBar onRetryModel={id=>{
        const component=useEditor.getState().document.kicad?.components.find(c=>c.id===id);
        const source=useEditor.getState().document.kicad;
        if(source&&component)void retryProjectModel(source,component.footprint);
      }} onNavigate={(issue:Diagnostic)=>{
        if(issue.componentId){
          const component=useEditor.getState().document.kicad?.components.find(c=>c.id===issue.componentId);
          if(component){
            useEditor.getState().selectComponent(component.id);
            setBrowserOpen(true);
            setActiveTab('assembly');
            const placement=useEditor.getState().document.placements?.find(p=>p.componentId===component.id);
            if(placement){
              const doc=useEditor.getState().document;
              const boards=assemblyBoards(doc);
              const owner=boards.find(b=>b.id===(placement.boardId??boards[0].id))??boards[0];
              const [x,z]=placement.freePositionMm??((pos:readonly [number,number,number])=>
                [pos[0],pos[2]] as [number,number])(holePosition(owner.definition,placement.anchorHole));
              const [wx,wz]=rotateBoardVector(x,z,owner.rotationQuarterTurns);
              setCameraCommand(prev=>({...prev,focus:[wx+owner.positionMm[0],
                placement.side==='bottom'?-owner.definition.thicknessMm:0,
                wz+owner.positionMm[1]],revision:prev.revision+1}));
            }
          }
        }else if(issue.wireId){
          useEditor.getState().selectWire(issue.wireId);
          setActiveTab('assembly');
        }
      }}/>
      {boardLibraryOpen && <BoardLibraryDialog darkMode={isDarkTheme}
        mode={boardLibraryTargetId?'change':'add'}
        current={assemblyBoards(project).find(b=>b.id===boardLibraryTargetId)?.definition??
          assemblyBoards(project)[0].definition}
        onClose={()=>setBoardLibraryOpen(false)}
        onApply={board=>{
          if(boardLibraryTargetId)return useEditor.getState().setBoardType(boardLibraryTargetId,board);
          useEditor.getState().addBoard(board);return true;
        }}/>}
      {placeAllOpen && <PlaceAllDialog darkMode={isDarkTheme} document={project}
        onClose={()=>setPlaceAllOpen(false)}
        onInspect={(id,tab)=>{
          setModelPreviewInitialTab(tab);
          setModelPreviewId(id);
        }}
        onPlace={(options,replaceExisting)=>{
          // Close the dialog first; the async planner yields to let the
          // viewport blur overlay paint before doing collision checks.
          setPlaceAllOpen(false);
          void useEditor.getState().placeAllAsync(options,replaceExisting);
        }}/>}
      {saveMergeReview&&<SaveMergeReviewDialog
        onConfirm={()=>closeSaveMergeReview(true)}
        onCancel={()=>closeSaveMergeReview(false)}/>}
      {discardDialogOpen&&<DiscardChangesDialog
        onConfirm={confirmDiscardEditSession}
        onCancel={()=>setDiscardDialogOpen(false)}/>}
      {appLogOpen && <ApplicationLogDialog onClose={() => setAppLogOpen(false)} />}
      {sourceReview && <KiCadSourceReviewDialog diff={sourceReview.diff}
        stale={sourceReview.baseline!==project}
        onAccept={acceptKiCadChanges} onReject={()=>setSourceReview(null)}/>}
      {pendingBulkUnplaceIds.length>0 && <ConfirmUnplaceDialog
        reference={`${pendingBulkUnplaceIds.length} selected components`}
        count={pendingBulkUnplaceIds.length}
        onCancel={()=>setPendingBulkUnplaceIds([])}
        onConfirm={skip=>{
          useEditor.getState().unplaceComponents(pendingBulkUnplaceIds);
          if(skip)setSkipUnplaceConfirmation(true);
          setPendingBulkUnplaceIds([]);
        }}/>}
      {pendingUnplaceId && (() => {
        const component=project.kicad?.components.find(c=>c.id===pendingUnplaceId);
        if (!component || !project.placements?.some(p=>p.componentId===pendingUnplaceId)) return null;
        return <ConfirmUnplaceDialog reference={component.reference}
          onCancel={() => setPendingUnplaceId(null)}
          onConfirm={(skipForSession)=>{
            removePlacement(pendingUnplaceId);
            if(skipForSession)setSkipUnplaceConfirmation(true);
            setPendingUnplaceId(null);
          }}/>;
      })()}
      {modelSettingsOpen && <SettingsDialog
        initialPage={settingsInitialPage}
        onClose={()=>setModelSettingsOpen(false)}
        theme={themePreference} onSetTheme={changeTheme}
        navigation={navigationPreference} onSetNavigation={setNavigationPreference}
        sourcePath={kicad?.sourcePath??null} autoSync={autoSyncKiCad}
        onSetAutoSync={setAutoSyncKiCad} onLocateSource={()=>void locateKiCadSource()}
        onSyncKiCad={()=>void refreshKiCad()}
        onCacheCleared={()=>clearModelResources()} />}
      {repairDialogOpen && kicad && (kicad.missingFootprints?.length ?? 0) > 0 &&
        <MissingFootprintDialog source={kicad}
          onRepair={(result: FootprintRepairResult) => {
            useEditor.getState().resolveKiCadFootprints(result);
            if (!result.missing.length) setRepairDialogOpen(false);
          }}
          onClose={() => setRepairDialogOpen(false)} />}
      {modelPreviewId && kicad && (() => {
        const component = kicad.components.find(c => c.id === modelPreviewId);
        return component ? <ModelPreviewModal darkMode={isDarkTheme} key={component.id+':'+modelPreviewInitialTab}
          initialTab={modelPreviewInitialTab}
          component={component} footprint={kicad.footprints?.[component.footprint]}
          onClose={() => setModelPreviewId(null)} /> : null;
      })()}
      {!buildPreview && paletteOpen && <CommandPalette query={paletteQuery} onQuery={setPaletteQuery}
        onClose={() => setPaletteOpen(false)} onCommand={runCommand} />}
      {!buildPreview && contextMenu && <ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} onCommand={runCommand} />}
      {!buildPreview && componentMenu && kicad && (() => {
        const component = kicad.components.find(c => c.id === componentMenu.id);
        if (!component) return null;
        const placement=project.placements?.find(p=>p.componentId===component.id);
        const placed=Boolean(placement);
        const locked=Boolean(placement?.locked);
        const boardOwner=assemblyBoards(project).find(b=>
          b.id===(placement?.boardId??assemblyBoards(project)[0].id))
          ??assemblyBoards(project)[0];
        const staged=Boolean(placement && isStagedOffBoard(
          boardOwner.definition,placement));
        const mapped = kicad.sheets.some(sheet =>
          sheet.locations?.some(location => location.componentId === component.id));
        if(selectedComponentIds.length>1&&selectedComponentIds.includes(component.id)){
          const placed=new Set((project.placements??[]).map(p=>p.componentId));
          const removable=new Set((project.placements??[])
            .filter(p=>!p.locked).map(p=>p.componentId));
          return <MultiComponentContextMenu menu={componentMenu}
            count={selectedComponentIds.length}
            unplaceable={selectedComponentIds.filter(id=>removable.has(id)).length}
            placeable={selectedComponentIds.filter(id=>!placed.has(id)).length}
            onPlace={()=>useEditor.getState().placeComponents(selectedComponentIds)}
            onUnplace={requestBulkUnplace}
            onClose={()=>setComponentMenu(null)}/>;
        }
        return <ComponentContextMenu menu={componentMenu} component={component}
          placed={placed} locked={locked} staged={staged} hasSchematicLocation={mapped}
          onAction={componentAction} onClose={() => setComponentMenu(null)} />;
      })()}
      {aboutOpen&&<div className="about-eddycraft-backdrop" role="presentation"
        onPointerDown={event=>{if(event.target===event.currentTarget)setAboutOpen(false);}}>
        <section className="about-eddycraft-dialog" role="dialog" aria-modal="true"
          aria-label="About EddyCraft">
          <button type="button" className="tiny-icon" title="Close"
            onClick={()=>setAboutOpen(false)}><X size={18}/></button>
          <img className="about-brand" src="/eddycraft-icon.svg" alt="" />
           <h2>EddyCraft</h2>
          <p>Version 0.3.0-beta.1</p>
          <small>3D-first perfboard design</small>
        </section>
      </div>}
      {helpOpen && <div className="help-overlay" onMouseDown={(event) => {
        if (event.target === event.currentTarget) setHelpOpen(false);
      }}>
        <div className="help-dialog" role="dialog" aria-modal="true" aria-label="EddyCraft controls">
          <div className="help-title"><strong>Workspace controls</strong>
            <button className="tiny-icon" onClick={() => setHelpOpen(false)} title="Close help"><X size={16} /></button>
          </div>
          <div className="help-rows">
            <span>W</span><span>Wiring</span>
            <span>S</span><span>Contextual shortcut bar</span>
            <span>Space</span><span>Finish current wire or component move</span>
            <span>Esc</span><span>Exit wire mode / close menu</span>
            <span>Six arrows</span><span>Forward, backward, left, right, up, down, each draggable either way</span>
            
            <span>Drag continuously</span><span>Reverse a bend, continue through a drilled hole</span>
            <span>Soldered holes</span><span>Starting and through-hole terminals show filled solder on both faces</span>
            <span>{navigationInput==='mouse'?'Middle drag':'Primary drag'}</span><span>Orbit camera</span>
            <span>Right drag</span><span>Pan camera</span>
            <span>Wheel</span><span>Inverted zoom</span>
            <span>Ctrl + Z / Y</span><span>Undo / redo</span>
            <span>Ctrl + K</span><span>Search commands</span>
          </div>
          
        </div>
      </div>}
    </div>
  );
}


