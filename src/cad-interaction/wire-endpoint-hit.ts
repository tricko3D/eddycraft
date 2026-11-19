import type {Vec3} from '../domain/geometry';

/** Map a click on a wire terminal lead to its physical endpoint. A click
 * farther along a wire remains a segment selection. Distances are in mm. */
export function wireEndpointAtHit(
  points:readonly Vec3[],hit:readonly [number,number,number],radiusMm=1.05,
):number|null {
  if(points.length<2)return null;
  const last=points.length-1;
  const distance=(index:number)=>Math.hypot(
    points[index][0]-hit[0],points[index][1]-hit[1],points[index][2]-hit[2],
  );
  const startDistance=distance(0),endDistance=distance(last);
  const index=startDistance<=endDistance?0:last;
  return Math.min(startDistance,endDistance)<=radiusMm?index:null;
}
