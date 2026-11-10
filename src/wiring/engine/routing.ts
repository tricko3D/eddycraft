import type {ProjectDocument} from '../../domain/document';
import {assemblyBoards} from '../../domain/document';
import type {Heading,Vec3} from '../../domain/geometry';
import {boardAtWorldXZ} from '../../domain/geometry/board-frames';
import type {PhysicalWire} from '../model/wire';
import {validateWireProposal,type ComponentObstacle} from './collisions';
import {anchorPoint,approachHoleDestination} from './connections';
import {delta,equal,orthogonal,simplify,EPS} from './geometry';

export function headingOf(wire:Pick<PhysicalWire,'points'>):Heading {
  for(let i=wire.points.length-1;i>0;i--){
    const from=wire.points[i-1],to=wire.points[i];
    const dx=to[0]-from[0],dz=to[2]-from[2];
    if(Math.hypot(dx,dz)>EPS) {
      const length=Math.hypot(dx,dz);
      return [dx/length,dz/length];
    }
  }
  return [1,0];
}

export function diameterOf(wire:PhysicalWire):number {
  return wire.diameterMm;
}

export interface WireProposal {
  wire:PhysicalWire|null;
  error:string|null;
}

/** One authoritative validation entry point for tip, segment and connection
 * gestures. A connected endpoint must coincide with its exact drilled anchor,
 * and a selected wire cannot become free-floating or change its start site.
 */
export function validatePhysicalProposal(
  project:ProjectDocument,wire:PhysicalWire,others:readonly PhysicalWire[],
  obstacles:readonly ComponentObstacle[]=[]
):string|null {
  const board=assemblyBoards(project).find(item=>item.id===wire.start.boardId);
  const initial=anchorPoint(project,wire.start);
  if(!board||!initial||wire.points.length<2||
    !equal(initial,wire.points[0]))return 'Missing or displaced starting board anchor';
  if(wire.points.some((point,i)=>i>0&&!orthogonal(wire.points[i-1],point)))
    return 'Wire route contains a diagonal or degenerate segment';
  if(wire.end.kind==='connected'){
    const ending=anchorPoint(project,wire.end.anchor);
    if(!ending||!equal(ending,wire.points.at(-1)!))
      return 'The destination does not terminate on its declared drilled hole';
  }
  // A drilled hole can host one top-face wire and one bottom-face wire,
  // but never two endpoints on the same face, even when they share a net.
  const occupies=(anchor:PhysicalWire['start'],other:PhysicalWire)=>{
    const same=(candidate:PhysicalWire['start'])=>
      candidate.boardId===anchor.boardId&&candidate.face===anchor.face&&
      candidate.hole.row===anchor.hole.row&&
      candidate.hole.column===anchor.hole.column;
    return same(other.start)||
      (other.end.kind==='connected'&&same(other.end.anchor));
  };
  for(const other of others){
    if(other.id===wire.id)continue;
    if(occupies(wire.start,other)||
      (wire.end.kind==='connected'&&occupies(wire.end.anchor,other)))
      return 'This drilled hole already has a wire on this face';
  }
  const collisions=validateWireProposal(project,wire,others,obstacles);
  return collisions.length
    ?'Invalid physical route: '+collisions[0].code
    :null;
}

/** Reconstruct the candidate entirely from the immutable drag-start route.
 * Mouse movement does not modify project documents, histories or anchors.
 * Retraction consumes the tail backwards across bends before extending in
 * a newly requested direction, preserving a single orthogonal polyline.
 */
export function extrudeWire(
  project:ProjectDocument,
  source:PhysicalWire,
  axis:Vec3,
  signedSteps:number,
  others:readonly PhysicalWire[],
  obstacles:readonly ComponentObstacle[]=[],
):WireProposal {
  if(source.end.kind!=='open')
    return {wire:null,error:'Reopen the connected end before extruding'};
  if(!Number.isInteger(signedSteps)||signedSteps===0||Math.abs(signedSteps)>10000)
    return {wire:null,error:'Invalid signed movement'};
  const magnitude=Math.hypot(...axis);
  if(Math.abs(magnitude-1)>1e-3||
    axis.filter(n=>Math.abs(n)>EPS).length!==1)
    return {wire:null,error:'Movement must follow one orthogonal axis'};
  const end=source.points.at(-1)!;
  const owner=boardAtWorldXZ(project,end[0],end[2]) ??
    assemblyBoards(project).find(item=>item.id===source.start.boardId)!;
  const step=Math.abs(axis[1])>EPS?source.diameterMm+.12:owner.definition.pitchMm;
  const direction:Vec3=[
    axis[0]*Math.sign(signedSteps),
    axis[1]*Math.sign(signedSteps),
    axis[2]*Math.sign(signedSteps),
  ];
  const translate=(point:Vec3,amount:number):Vec3=>[
    point[0]+amount*direction[0],
    point[1]+amount*direction[1],
    point[2]+amount*direction[2],
  ];
  let remaining=Math.abs(signedSteps)*step;
  const points=source.points.map((p):Vec3=>[p[0],p[1],p[2]]);
  while(remaining>EPS&&points.length>1){
    const tail=points.at(-1)!,previous=points.at(-2)!;
    const segment=delta(tail,previous);
    const length=Math.hypot(...segment);
    const projection=segment.reduce((v,n,i)=>v+n*direction[i],0);
    if(projection>=-EPS)break;
    if(remaining>=length-EPS){
      points.pop();remaining-=length;
    }else{
      points[points.length-1]=translate(tail,remaining);
      remaining=0;
    }
  }
  if(remaining>EPS){
    const tip=points.at(-1)!;
    let target=translate(tip,remaining);
    const proposed:PhysicalWire={...source,points};
    if((source.start.face==='top'&&direction[1]<-EPS)||
      (source.start.face==='bottom'&&direction[1]>EPS)){
      const anchor=approachHoleDestination(project,proposed,target[1]);
      if(anchor){
        const point=anchorPoint(project,anchor);
        if(!point)return {wire:null,error:'Missing board-hole destination'};
        target=point;
        points.push(target);
        const completed:PhysicalWire={...source,points:simplify(points),
          end:{kind:'connected',anchor}};
        const error=validatePhysicalProposal(project,completed,others,obstacles);
        return {wire:error?null:completed,error};
      }
    }
    if(points.length>=2){
      const penultimate=points.at(-2)!;
      const last=points.at(-1)!;
      const preceding=delta(last,penultimate);
      const scalar=preceding.reduce((v,n,i)=>v+n*direction[i],0);
      if(orthogonal(penultimate,last)&&scalar>EPS &&
        preceding.every((n,i)=>Math.abs(n)<EPS||Math.abs(direction[i])>EPS))
        points[points.length-1]=target;
      else points.push(target);
    }else points.push(target);
  }
  const output={...source,points:simplify(points)};
  if(output.points.length<2||equal(output.points.at(-1)!,source.points.at(-1)!))
    return {wire:null,error:'Wire cannot retract past its physical starting anchor'};
  const error=validatePhysicalProposal(project,output,others,obstacles);
  return {wire:error?null:output,error};
}
