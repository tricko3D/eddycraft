/** CAD-facing labels. The engine remains Three.js Y-up:
 * world X -> CAD X, world Z -> CAD Y, world Y -> CAD Z.
 * Never reassign physical coordinates, persisted geometry or camera normals.
 */
export const CAD_AXIS_LABELS=['X','Z','Y'] as [string,string,string];
export const CAD_AXIS_COLORS=['#d66b62','#5b8ce1','#5ca46f'] as [string,string,string];
export function worldToCadPosition(world:[number,number,number]):[number,number,number] {
  return [world[0],world[2],world[1]];
}
