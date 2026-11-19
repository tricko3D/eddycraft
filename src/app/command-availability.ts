import {decideEditorCommand,modeFromSession,type EditorModeKind,type EditorCommand} from '../editor/machine';
import {canMoveSelection} from '../editor/selection-policy';
import type {ProjectDocument} from '../domain/document';

/** Single source of truth for contextual CAD commands. Unavailable actions
 * are removed from toolbar, menus and command search, never rendered disabled. */
export interface CommandContext {
  history:number;
  future:number;
  selectedWireId:string|null;
  selectedWireIds?:readonly string[];
  wireCount?:number;
  activeWireId:string|null;
  selectedComponentId:string|null;
  placedComponent:boolean;
  lockedPlacement?:boolean;
  /** Atomic move eligibility, rejects a group if any member is locked or unplaced. */
  movableSelection?:boolean;
  hasMissingFootprints:boolean;
  editorMode?:EditorModeKind;
  dragging?:boolean;
}
/** One projection for ribbon, menu and command search.
 * Derive selection eligibility from the actual selected component set rather
 * than from any unlocked member. The projection is pure and testable. */
export interface CommandStateSnapshot {
  history:readonly unknown[];future:readonly unknown[];
  selectedWireId:string|null;selectedWireIds?:readonly string[];activeWireId:string|null;
  selectedComponentId:string|null;selectedComponentIds:readonly string[];
  document:Pick<ProjectDocument,'placements'|'kicad'>&Partial<Pick<ProjectDocument,'wires'>>;
  editSession:{kind:'move'|'wire'|'board-join';undoHistory?:readonly unknown[];redoHistory?:readonly unknown[]}|null;
  placementGesture:unknown|null;wireHandleDragging:boolean;
}
export function commandContextFromState(state:CommandStateSnapshot):CommandContext {
  const placements=state.document.placements??[];
  const ids=new Set(state.selectedComponentIds);
  const chosen=placements.filter(p=>ids.has(p.componentId));
  const movableSelection=canMoveSelection(state.selectedComponentIds,placements);
  return {
    history:state.editSession?(state.editSession.undoHistory?.length??0):state.history.length,
    future:state.editSession?(state.editSession.redoHistory?.length??0):state.future.length,
    selectedWireId:state.selectedWireId,selectedWireIds:state.selectedWireIds,
    wireCount:state.document.wires?.length??0,activeWireId:state.activeWireId,
    selectedComponentId:state.selectedComponentId,
    placedComponent:chosen.some(p=>!p.locked),
    lockedPlacement:chosen.length>0&&chosen.every(p=>Boolean(p.locked)),
    movableSelection,
    hasMissingFootprints:Boolean(state.document.kicad?.missingFootprints?.length),
    editorMode:modeFromSession(state.editSession),
    dragging:Boolean(state.placementGesture||state.wireHandleDragging),
  };
}
/** Read-only Build Guide leaves application navigation and inspection usable,
 * but never dispatches circuit edits or history operations to the editor. */
const BUILD_GUIDE_COMMANDS = new Set([
  'new','open','save','save-as','settings','manage-models','application-log',
  'view-3d-model',
  'view-isometric','view-top','view-bottom','view-front','view-left','view-right',
  'toggle-grid','toggle-browser','toggle-inspector',
  'navigation-auto','navigation-mouse','navigation-trackpad',
  'help','about',
]);
export function commandAllowedInBuildGuide(id:string|undefined,guideOpen:boolean):boolean {
  return !guideOpen || (id!==undefined && BUILD_GUIDE_COMMANDS.has(id));
}

export function commandAvailable(id:string|undefined,c:CommandContext):boolean {
  if (!id) return true;
  const migrated:Partial<Record<string,EditorCommand>>={
    'move-component':'enter-move',
    'wire':'enter-wire',
    'cut-wire':'enter-wire',
    'pencil-wire':'enter-wire',
    'delete-wire-tool':'enter-wire',
    'strip-wire':'enter-wire',
    'bridge-wire':'enter-wire',
    'unplace-component':'unplace',
    'place-all':'place-all',
    'select-all-components':'select-components',
    'select-all-wires':'select-wire',
    'undo':'undo','redo':'redo',
    'delete-wire':'delete-wire','finish-wire':'accept',
    'board-library':'modify-board',
  };
  const command=migrated[id];
  const mode=c.editorMode??'idle';
  if(id==='select'&&mode!=='idle')return false;
  if(command&&decideEditorCommand({
    mode,dragging:c.dragging??false,
  },command).kind==='reject')return false;
  switch(id) {
    case 'undo':return c.history>0;
    case 'redo':return c.future>0;
    case 'delete-wire':return Boolean(c.selectedWireId||c.selectedWireIds?.length);
    case 'select-all-wires':return Boolean(c.wireCount)&&!c.activeWireId&&mode==='idle';
    case 'finish-wire':return mode==='wire-edit';
    // Pliers also switches safely from an unfinished tip to cutting.
    case 'delete-wire-tool':case 'cut-wire':case 'pencil-wire':case 'strip-wire':case 'bridge-wire':
      return mode==='wire-edit';
    case 'move-component':
      // Move can be armed before a component has been selected. Once picked,
      // the store checks the entire selection atomically before entering Move.
      return true;
    case 'unplace-component':
      return c.placedComponent && !c.lockedPlacement;
    case 'view-3d-model':return Boolean(c.selectedComponentId);
    case 'resolve-footprints':return c.hasMissingFootprints;
    case 'export-glb':case 'edit-wire':case 'bend-wire':case 'junction':
    case 'measure':case 'highlight-net':return false;
    case 'place-component':case 'rotate-component':return false;
    default:return true;
  }
}

