/** Geometry-only dismissal policy for the ephemeral CAD selection popup.
 * Give the cursor a forgiving corridor from its original click into the
 * menu. Crossing the small spawn gap must never close it; moving well
 * outside both the menu and the click point closes it immediately.
 */
export interface PointerPoint {x:number;y:number}
export interface PopupBounds {left:number;right:number;top:number;bottom:number}
export const OVERLAP_EXIT_MARGIN_PX=88;

export function distanceFromPopup(point:PointerPoint,bounds:PopupBounds):number {
  const dx=Math.max(bounds.left-point.x,0,point.x-bounds.right);
  const dy=Math.max(bounds.top-point.y,0,point.y-bounds.bottom);
  return Math.hypot(dx,dy);
}

export function keepOverlapOpen(
  pointer:PointerPoint,
  origin:PointerPoint,
  popup:PopupBounds,
  margin=OVERLAP_EXIT_MARGIN_PX,
):boolean {
  return distanceFromPopup(pointer,popup)<=margin ||
    Math.hypot(pointer.x-origin.x,pointer.y-origin.y)<=margin;
}
