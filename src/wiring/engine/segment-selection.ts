import type {PhysicalWire} from '../model/wire';
import type {Vec3} from '../../domain/geometry';
import {onSegment,EPS} from './geometry';

/** Track the same real conductor sections after the solver adds or removes
 * elbows. This is transient selection, not persisted project metadata.
 * Segment indices alone cannot survive topology-changing drag geometry.
 */
export function remapMovedSegmentSelection(
  before:PhysicalWire,after:PhysicalWire,
  selected:readonly number[],displacement:Vec3,
):number[] {
  const matched=new Set<number>();
  for(const index of selected){
    const a=before.points[index],b=before.points[index+1];
    if(!a||!b)continue;
    // An anchored starting lead may be selected for inspection without being
    // part of the movable group. It remains the same physical first segment.
    if(index===0){matched.add(0);continue;}
    const mid:Vec3=[
      (a[0]+b[0])/2+displacement[0],
      (a[1]+b[1])/2+displacement[1],
      (a[2]+b[2])/2+displacement[2],
    ];
    const axis=[0,1,2].find(i=>Math.abs(a[i]-b[i])>EPS);
    if(axis===undefined)continue;
    const replacement=after.points.findIndex((point,j)=>{
      if(j>=after.points.length-1)return false;
      const next=after.points[j+1];
      const nextAxis=[0,1,2].find(i=>Math.abs(point[i]-next[i])>EPS);
      return nextAxis===axis&&onSegment(mid,point,next,.035);
    });
    if(replacement>=0)matched.add(replacement);
  }
  return [...matched].sort((a,b)=>a-b);
}

/** Preserve selected vertex identities after automatically inserted elbows. */
export function remapMovedVertices(
  before:PhysicalWire,after:PhysicalWire,
  selected:readonly number[],displacement:Vec3,
):number[] {
  const indices=new Set<number>();
  for(const index of selected){
    const p=before.points[index];
    if(!p)continue;
    const target:Vec3=[
      p[0]+displacement[0],p[1]+displacement[1],p[2]+displacement[2],
    ];
    const found=after.points.findIndex(candidate=>
      Math.hypot(candidate[0]-target[0],candidate[1]-target[1],
        candidate[2]-target[2])<.035);
    if(found>=0)indices.add(found);
  }
  return [...indices].sort((a,b)=>a-b);
}
