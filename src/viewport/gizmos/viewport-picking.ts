import {GIZMO_HIT_PRIORITY} from './gizmo-theme';
/** Sorting only actual raycast intersections, never overriding mesh hits
 * outside the handle's true proxy. Stable distance order within a priority. */
export function prioritizeEditorIntersections<T extends {
  distance:number;object:{userData:{editorPickPriority?:number}};
}>(hits:T[]):T[] {
  return [...hits].sort((a,b)=>{
    const ap=a.object.userData.editorPickPriority??0;
    const bp=b.object.userData.editorPickPriority??0;
    return bp-ap || a.distance-b.distance;
  });
}
/** Shared flag applied to each interactive hit proxy, not its render group. */
export const GIZMO_PICK_DATA={editorPickPriority:GIZMO_HIT_PRIORITY} as const;
