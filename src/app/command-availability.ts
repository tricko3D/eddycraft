import {decideEditorCommand,type EditorModeKind,type EditorCommand} from '../editor/machine';

/** Single source of truth for contextual CAD commands. Unavailable actions
 * are removed from toolbar, menus and command search, never rendered disabled. */
export interface CommandContext {
  history:number;
  future:number;
  selectedWireId:string|null;
  activeWireId:string|null;
  selectedComponentId:string|null;
  placedComponent:boolean;
  lockedPlacement?:boolean;
  hasMissingFootprints:boolean;
  editorMode?:EditorModeKind;
  dragging?:boolean;
}
export function commandAvailable(id:string|undefined,c:CommandContext):boolean {
  if (!id) return true;
  const migrated:Partial<Record<string,EditorCommand>>={
    'move-component':'enter-move',
    'wire':'enter-wire',
    'unplace-component':'unplace',
    'place-all':'place-all',
    'select-all-components':'select-components',
    'undo':'undo','redo':'redo',
    'delete-wire':'delete-wire','finish-wire':'finish-current-wire',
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
    case 'delete-wire':return Boolean(c.selectedWireId);
    case 'finish-wire':return Boolean(c.activeWireId);
    case 'move-component':case 'unplace-component':
      return c.placedComponent && !c.lockedPlacement;
    case 'view-3d-model':return Boolean(c.selectedComponentId);
    case 'resolve-footprints':return c.hasMissingFootprints;
    case 'export-glb':case 'edit-wire':case 'bend-wire':case 'junction':
    case 'measure':case 'highlight-net':return false;
    case 'place-component':case 'rotate-component':return false;
    default:return true;
  }
}
