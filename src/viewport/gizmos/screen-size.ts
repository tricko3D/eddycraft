/**
 * A shared screen-space sizing contract for both single/group and wire gizmos.
 * No lower-scale clamp: large group radii must never disable zoom scaling.
 */
export function gizmoScreenScale(worldPerPixel:number,
  referenceWorldSize:number,targetPixels:number):number {
  if(!Number.isFinite(worldPerPixel)||worldPerPixel<=0||
    !Number.isFinite(referenceWorldSize)||referenceWorldSize<=0||
    !Number.isFinite(targetPixels)||targetPixels<=0)return 1;
  return worldPerPixel*targetPixels/referenceWorldSize;
}
export function perspectiveWorldPerPixel(distance:number,fovDeg:number,
  zoom:number,viewportHeight:number):number {
  return 2*distance*Math.tan(fovDeg*Math.PI/360)/
    Math.max(0.01,zoom)/Math.max(1,viewportHeight);
}
export function orthographicWorldPerPixel(top:number,bottom:number,
  zoom:number,viewportHeight:number):number {
  return Math.abs(top-bottom)/Math.max(.01,zoom)/Math.max(1,viewportHeight);
}
