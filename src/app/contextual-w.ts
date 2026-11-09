import type {SelectionTarget} from '../editor/selection';

/** W is an action on the current selection, never an unprompted Wire tool.
 * A footprint resolves to the same component ID as its 3D model. */
export function contextualWCommand(target:SelectionTarget):'move-component'|'wire'|'start-wire'|null {
  if(target.kind==='components' && target.ids.length>0)return 'move-component';
  if(target.kind==='wire')return 'wire';
  if(target.kind==='hole')return 'start-wire';
  return null;
}
