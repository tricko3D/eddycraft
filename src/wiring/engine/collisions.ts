import type {PhysicalWire} from '../model/wire';
import {assemblyBoards,type BoardInstance,type ProjectDocument} from '../../domain/document';
import {boardPhysicalSize} from '../../domain/board-assembly';
import {worldToBoardXZ,drilledHoleAtLocalXZ,boardHoleWorld} from '../../domain/geometry/board-frames';
import type {Vec3} from '../../domain/geometry';
import {closestSegmentDistance,equal,orthogonal,EPS} from './geometry';

export interface RouteCollision {
  code:'degenerate'|'diagonal'|'self-contact'|'other-wire'|'substrate';
  index:number;
  otherWireId?:string;
}
/** Pure conductor clearance. Intended electrical contacts are represented
 * explicitly elsewhere, not inferred from crossed cylinders. */
export function validateConductorGeometry(
  wire:PhysicalWire,
  otherWires:readonly PhysicalWire[],
  clearanceMm=.1,
):RouteCollision[] {
  const errors:RouteCollision[]=[];
  const points=wire.points;
  for(let i=0;i<points.length-1;i++){
    const a=points[i],b=points[i+1];
    if(equal(a,b)){errors.push({code:'degenerate',index:i});continue;}
    if(!orthogonal(a,b)){errors.push({code:'diagonal',index:i});continue;}
    for(let j=0;j<i-1;j++){
      if(!orthogonal(points[j],points[j+1]))continue;
      const dist=closestSegmentDistance(a,b,points[j],points[j+1]);
      if(dist<wire.diameterMm+clearanceMm-EPS)
        errors.push({code:'self-contact',index:i});
    }
    for(const other of otherWires){
      if(other.id===wire.id)continue;
      for(let j=0;j<other.points.length-1;j++){
        if(closestSegmentDistance(a,b,other.points[j],other.points[j+1])<
          (wire.diameterMm+other.diameterMm)/2+clearanceMm-EPS){
          errors.push({code:'other-wire',index:i,otherWireId:other.id});
          break;
        }
      }
    }
  }
  return errors;
}

/** Clip an axis-aligned conductor against the solid substrate's expanded
 * three-dimensional envelope, after transforming to each board frame.
 * Valid vertical drilled-hole entries are the sole allowed penetration.
 */
function intersectsBoardSolid(a:Vec3,b:Vec3,board:BoardInstance,radius:number):boolean {
  const [ax,az]=worldToBoardXZ(board,a[0],a[2]);
  const [bx,bz]=worldToBoardXZ(board,b[0],b[2]);
  const [width,depth]=boardPhysicalSize(board.definition);
  let low=0,high=1;
  const clip=(x0:number,x1:number,min:number,max:number):boolean=>{
    const d=x1-x0;
    if(Math.abs(d)<EPS)return x0>=min&&x0<=max;
    const t0=(min-x0)/d,t1=(max-x0)/d;
    low=Math.max(low,Math.min(t0,t1));
    high=Math.min(high,Math.max(t0,t1));
    return low<=high;
  };
  return clip(ax,bx,-width/2-radius,width/2+radius)&&
    clip(az,bz,-depth/2-radius,depth/2+radius)&&
    clip(a[1],b[1],-board.definition.thicknessMm-radius,radius);
}
export function validateBoardGeometry(
  project:ProjectDocument,
  wire:PhysicalWire,
  clearanceMm=.08,
):RouteCollision[] {
  const errors:RouteCollision[]=[];
  const r=wire.diameterMm/2+clearanceMm;
  for(let i=0;i<wire.points.length-1;i++){
    const a=wire.points[i],b=wire.points[i+1];
    for(const board of assemblyBoards(project)){
      if(!intersectsBoardSolid(a,b,board,r))continue;
      if(Math.hypot(b[0]-a[0],b[2]-a[2])>EPS){
        errors.push({code:'substrate',index:i});continue;
      }
      const [x,z]=worldToBoardXZ(board,a[0],a[2]);
      const hole=drilledHoleAtLocalXZ(board.definition,x,z);
      if(!hole){
        errors.push({code:'substrate',index:i});continue;
      }
      const [hx,,hz]=boardHoleWorld(board,hole);
      if(Math.hypot(hx-a[0],hz-a[2])>EPS ||
        wire.diameterMm>board.definition.holeRadiusMm*2-.04)
        errors.push({code:'substrate',index:i});
    }
  }
  return errors;
}
export function validateWireProposal(project:ProjectDocument,
  wire:PhysicalWire,others:readonly PhysicalWire[]):RouteCollision[] {
  return [
    ...validateConductorGeometry(wire,others),
    ...validateBoardGeometry(project,wire),
  ];
}
