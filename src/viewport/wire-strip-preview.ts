import type {Vec3} from '../domain/geometry';

/** Project the hover hit onto the canonical wire segment, exactly as
 * stripWireAt interprets Shift-click boundaries (without grid snapping).
 * This is a display-only coordinate; stored wire geometry is not changed. */
export function projectStripBoundary(from:Vec3,to:Vec3,hit:Vec3):Vec3|null{
  const delta:Vec3=[to[0]-from[0],to[1]-from[1],to[2]-from[2]];
  const lengthSq=delta[0]**2+delta[1]**2+delta[2]**2;
  if(lengthSq<1e-9)return null;
  const rawT=((hit[0]-from[0])*delta[0]+
    (hit[1]-from[1])*delta[1]+
    (hit[2]-from[2])*delta[2])/lengthSq;
  const t=Math.max(0,Math.min(1,rawT));
  return [from[0]+delta[0]*t,from[1]+delta[1]*t,from[2]+delta[2]*t];
}
