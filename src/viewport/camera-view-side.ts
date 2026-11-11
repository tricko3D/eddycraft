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

/** Visible board face is determined by the live camera orbit, not just the flip button.
 * A camera above its orbit target sees the component face; below it sees solder.
 * Retain the previous label while exactly edge-on to avoid flicker. */
export function cameraFacingSide(
  cameraY:number,targetY:number,previous:CameraViewSide='component',
):CameraViewSide{
  const delta=cameraY-targetY;
  if(Math.abs(delta)<0.01)return previous;
  return delta>0?'component':'solder';
}
