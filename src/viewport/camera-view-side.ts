/** View-only orientation of the physical board normal.
 * ProtoCAD keeps world Y unchanged: +Y is the component side, -Y solder.
 * The camera toggles its up pole and reflects its pose across its orbit
 * target, while the reference grid switches to the opposite board face.
 */
export type CameraViewSide='component'|'solder';

export function toggleCameraViewSide(side:CameraViewSide):CameraViewSide {
  return side==='component'?'solder':'component';
}
export function cameraUpY(side:CameraViewSide):1|-1 {
  return side==='component'?1:-1;
}
export function cameraGridY(side:CameraViewSide):number {
  return side==='component'?-2.6:2.6;
}
export function reflectCameraHeight(cameraY:number,orbitTargetY:number):number {
  return orbitTargetY*2-cameraY;
}
