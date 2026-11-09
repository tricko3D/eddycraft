import type {PhysicalWire} from '../model/wire';
import type {Vec3} from '../../domain/geometry';
import {equal,orthogonal,simplify} from './geometry';
import {validateWireProposal} from './collisions';
import type {ProjectDocument} from '../../domain/document';

/** Adjacent elbows are reconstructed from their original outer vertices.
 * This avoids diagonal stretches caused by translating the two ends alone. */
export function displaceSegment(
  wire:PhysicalWire,
  index:number,
  displacement:Vec3,
  _others:readonly PhysicalWire[],
):PhysicalWire|null {
  if(!Number.isInteger(index)||index<1||index>=wire.points.length-1 ||
    !displacement.every(Number.isFinite))return null;
  const a=wire.points[index],b=wire.points[index+1];
  if(!orthogonal(a,b))return null;
  const newA:Vec3=[a[0]+displacement[0],a[1]+displacement[1],a[2]+displacement[2]];
  const newB:Vec3=[b[0]+displacement[0],b[1]+displacement[1],b[2]+displacement[2]];
  // Only one axis may be moved per drag, and not along the segment itself.
  const axis=[0,1,2].find(k=>Math.abs(a[k]-b[k])>1e-5)!;
  if(Math.abs(displacement[axis])>1e-5 ||
    displacement.filter(n=>Math.abs(n)>1e-5).length!==1)return null;
  const previous=wire.points[index-1];
  const following=wire.points[index+2];
  // A last segment has no following elbow when its endpoint is open.
  // That free tip is allowed to translate; only a connected end is fixed.
  if(!previous||(!following&&wire.end.kind==='connected'))return null;

  // Preserve the *original* elevated elbows when a perpendicular drag would
  // otherwise make a diagonal with an anchored lead. Connecting at the pad
  // surface instead would create a new wire section through the substrate.
  // In a straight lead-run-lead wire this yields:
  // pad -> original elbow -> offset elbow -> offset run ->
  // original elbow -> pad.
  // Existing aligned neighbours still extend/contract without extra bends.
  const needsLeadingElbow=!orthogonal(previous,newA)&&!equal(previous,newA);
  const needsTrailingElbow=following!==undefined&&
    !orthogonal(newB,following)&&!equal(newB,following);
  const points:Vec3[]=[
    ...wire.points.slice(0,index),
    ...(needsLeadingElbow?[a]:[]),
    newA,newB,
    ...(needsTrailingElbow?[b]:[]),
    ...wire.points.slice(index+2),
  ];
  const normalized=simplify(points);
  if(normalized.length<2)return null;
  if(!equal(normalized[0],wire.points[0]))return null;
  if(wire.end.kind==='connected'&&!equal(normalized.at(-1)!,wire.points.at(-1)!))
    return null;
  const result={...wire,points:normalized};
  return result.points.some((p,i)=>i>0&&!orthogonal(result.points[i-1],p))?null:result;
}
export function signedElevationLevels(
  deltaMm:number,diameterMm:number,clearanceMm=.12,
):number {
  const step=diameterMm+clearanceMm;
  return Math.round(deltaMm/step);
}

export function insertBend(project:ProjectDocument,wire:PhysicalWire,index:number,
  others:readonly PhysicalWire[]):PhysicalWire|null {
  if(!Number.isInteger(index)||index<0||index>=wire.points.length-1)return null;
  const a=wire.points[index],b=wire.points[index+1];
  const midpoint:Vec3=[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
  const candidate={...wire,points:[...wire.points.slice(0,index+1),
    midpoint,...wire.points.slice(index+1)]};
  return validateWireProposal(project,candidate,others).length?null:candidate;
}
export function removeBend(project:ProjectDocument,wire:PhysicalWire,index:number,
  others:readonly PhysicalWire[]):PhysicalWire|null {
  const vertex=Math.min(wire.points.length-2,index+1);
  if(vertex<=0||vertex>=wire.points.length-1)return null;
  const candidate={...wire,points:wire.points.filter((_,i)=>i!==vertex)};
  if(candidate.points.some((p,i)=>i>0&&!orthogonal(candidate.points[i-1],p)))return null;
  return validateWireProposal(project,candidate,others).length?null:candidate;
}
