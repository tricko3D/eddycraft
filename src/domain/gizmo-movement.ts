/** Shared placement-gizmo math, independent from Three.js and React. */
export function normalizedQuarterTurn(turn: number): 0 | 1 | 2 | 3 {
  return ((turn % 4 + 4) % 4) as 0 | 1 | 2 | 3;
}

/** Convert mouse motion projected along a world-space X/Z handle into whole
 * board-hole steps. A nearly edge-on axis is not stable enough to edit. */
export function projectedAxisSteps(
  movement: readonly [number, number],
  screenPitch: readonly [number, number],
): number | null {
  const [dx, dy] = movement;
  const [sx, sy] = screenPitch;
  const magnitude = sx * sx + sy * sy;
  if (!Number.isFinite(magnitude) || magnitude < 4
      || !Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  return Math.max(-10000, Math.min(10000,
    Math.round((dx * sx + dy * sy) / magnitude)));
}

/** Free movement along the selected world axis, measured in millimetres.
 * A magnetic hole snap is a separate decision, so this function never forces
 * a staged component onto the board. */
export function projectedAxisOffsetMm(
  movement:readonly [number,number],
  screenPitch:readonly [number,number],
  pitchMm:number,
):number|null {
  const [dx,dy]=movement,[sx,sy]=screenPitch;
  const denom=sx*sx+sy*sy;
  if (denom<4 || !Number.isFinite(denom) || !Number.isFinite(dx)
    || !Number.isFinite(dy) || !Number.isFinite(pitchMm) || pitchMm<=0)
    return null;
  return (dx*sx+dy*sy)/denom*pitchMm;
}

/** Continuous Y-axis rotation, normalized without adding four-turn jumps
 * when a user crosses the -π/+π boundary. */
export function normalizeYawDegrees(degrees:number):number {
  return ((degrees%360)+360)%360;
}
export function shortestAngleDelta(next:number,previous:number):number {
  let delta=next-previous;
  if(delta>Math.PI) delta-=Math.PI*2;
  else if(delta< -Math.PI) delta+=Math.PI*2;
  return delta;
}

/** Screen-space ring drag also works when the camera is almost level with
 * the ring plane. Ray/plane intersection is unstable in that view. */
export function angleFromScreenPointer(
  pointerX:number,pointerY:number,centerX:number,centerY:number,
):number|null {
  const x=pointerX-centerX,y=pointerY-centerY;
  if(!Number.isFinite(x)||!Number.isFinite(y)||Math.hypot(x,y)<2)
    return null;
  return Math.atan2(y,x);
}

/** Magnetic yaw stops at 0/90/180/270 degrees. Between stops the Spore-style
 * rotation ball stays continuous, rather than forcing a 90-degree grid.
 * The wider release window provides hysteresis so small trackpad movements
 * don't cause jitter when hovering near a cardinal angle. */
export function snapYawDegrees(
  rawDegrees:number,
  currentStop:number|null=null,
  enterTolerance=15,
  releaseTolerance=22,
): {angle:number; stop:number|null} {
  const angle=normalizeYawDegrees(rawDegrees);
  if (!Number.isFinite(angle)) return {angle:0,stop:null};
  const distance=(a:number,b:number)=>{
    const diff=Math.abs(normalizeYawDegrees(a-b));
    return Math.min(diff,360-diff);
  };
  if (currentStop!==null && distance(angle,currentStop)<=releaseTolerance) {
    return {angle:normalizeYawDegrees(currentStop),stop:normalizeYawDegrees(currentStop)};
  }
  const nearest=normalizeYawDegrees(Math.round(angle/90)*90);
  if (distance(angle,nearest)<=enterTolerance) {
    return {angle:nearest,stop:nearest};
  }
  return {angle,stop:null};
}

/** Invert the projected X/Z axes of the 3D rotation ring. In an oblique
 * camera view the ring appears as an ellipse, so a screen-space polar angle
 * does NOT correspond to the world Y rotation. This mapping restores true
 * 90° quarter turns while keeping input usable with a mouse or trackpad.
 * Input axes are the screen projections of equal-length world X and Z vectors
 * starting at the visible ring center. */
export function angleFromProjectedRingPointer(
  pointerX:number, pointerY:number, centerX:number, centerY:number,
  axisX:readonly [number,number], axisZ:readonly [number,number],
):number|null {
  const px=pointerX-centerX,py=pointerY-centerY;
  const [xx,xy]=axisX,[zx,zy]=axisZ;
  const determinant=xx*zy-xy*zx;
  const norm=Math.hypot(xx,xy)*Math.hypot(zx,zy);
  if (![px,py,determinant,norm].every(Number.isFinite)
    || norm < 4 || Math.abs(determinant)/norm < 0.045) return null;
  const u=(px*zy-py*zx)/determinant;
  const v=(xx*py-xy*px)/determinant;
  if(Math.hypot(u,v)<0.06) return null;
  return Math.atan2(v,u);
}
