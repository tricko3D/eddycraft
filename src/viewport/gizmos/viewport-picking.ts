import {GIZMO_HIT_PRIORITY} from './gizmo-theme';
import {sortCadIntersections,type CadIntersection} from '../../cad-interaction/selection-resolver';

/** Exactly one semantic ranking shared by R3F and the overlap cycler. */
export function prioritizeEditorIntersections<T extends CadIntersection>(hits:T[]):T[] {
  return sortCadIntersections(hits);
}
/** Tool hit proxies still outrank selection candidates. */
export const GIZMO_PICK_DATA={editorPickPriority:GIZMO_HIT_PRIORITY} as const;
