import type {PhysicalWire} from '../model/wire';
import type {Vec3} from '../../domain/geometry';
import {onSegment,simplify,EPS} from './geometry';
import {assemblyBoards,type ProjectDocument} from '../../domain/document';
import {boardHoleWorld} from '../../domain/geometry/board-frames';
import {snapWireCut} from './cut-snap';

/** An unrestricted single cut is projected onto the 3D conductor centreline.
 * The cutting plane is orthogonal to the segment, not the perfboard grid. */
export interface SingleWireCut {
  wireId:string;
  segmentIndex:number;
  point:Vec3;
}

export function projectSingleWireCut(
  wire:PhysicalWire,segmentIndex:number,pointer:Vec3,
):SingleWireCut|null {
  if(!Number.isInteger(segmentIndex)||segmentIndex<0||
    segmentIndex>=wire.points.length-1)return null;
  const a=wire.points[segmentIndex],b=wire.points[segmentIndex+1];
  const d:Vec3=[b[0]-a[0],b[1]-a[1],b[2]-a[2]];
  const length2=d[0]*d[0]+d[1]*d[1]+d[2]*d[2];
  if(length2<EPS*EPS)return null;
  const t=Math.max(0,Math.min(1,(
    (pointer[0]-a[0])*d[0]+
    (pointer[1]-a[1])*d[1]+
    (pointer[2]-a[2])*d[2])/length2));
  const halfKerf=Math.max(.36,wire.diameterMm/2+.09);
  if(t*Math.sqrt(length2)<halfKerf+EPS||
    (1-t)*Math.sqrt(length2)<halfKerf+EPS)return null;
  return {wireId:wire.id,segmentIndex,point:[
    a[0]+t*d[0],a[1]+t*d[1],a[2]+t*d[2],
  ]};
}

/** Quantize the cut to the actual board-hole lattice when the conductor
 * follows the grid. Other valid 3D wire sections use the same spatial pitch,
 * except vertical leads which snap to the conductor elevation increment.
 * Both the red plane and the commit call this exact function.
 */
export function snapSingleWireCut(project:ProjectDocument,
  wire:PhysicalWire,segmentIndex:number,pointer:Vec3):SingleWireCut|null {
  const projected=projectSingleWireCut(wire,segmentIndex,pointer);
  if(!projected)return null;
  const hole=snapWireCut(project,wire,segmentIndex,projected.point);
  if(hole)return projectSingleWireCut(wire,segmentIndex,hole.point);
  const a=wire.points[segmentIndex],b=wire.points[segmentIndex+1];
  const axis=[0,1,2].find(i=>Math.abs(a[i]-b[i])>EPS);
  if(axis===undefined)return null;
  const board=assemblyBoards(project).find(board=>board.id===wire.start.boardId)
    ??assemblyBoards(project)[0];
  const step=axis===1?wire.diameterMm+.12:board.definition.pitchMm;
  if(step<=EPS)return null;
  const origin=axis===1?a[1]:boardHoleWorld(board,{
    column:0,row:0,
  })[axis];
  const snap=origin+Math.round((projected.point[axis]-origin)/step)*step;
  const target:Vec3=[
    axis===0?snap:projected.point[0],
    axis===1?snap:projected.point[1],
    axis===2?snap:projected.point[2],
  ];
  return projectSingleWireCut(wire,segmentIndex,target);
}

/** Split at exactly one 3D plane. Each surviving wire must keep a real
 * drilled-hole anchor, so a floating offcut from an open wire is discarded.
 * A two-ended conductor yields two independently anchored, open-ended wires.
 * Trim only a physical kerf, leaving two visually and electrically separate
 * conductor ends with full undo/redo semantics owned by the store. */
export function resolveSingleCut(
  wire:PhysicalWire,cut:SingleWireCut,newId:string,
):PhysicalWire[]|null {
  const {segmentIndex:index,point}=cut;
  if(wire.id!==cut.wireId||!newId||newId===wire.id||
    !Number.isInteger(index)||index<0||index>=wire.points.length-1)return null;
  const a=wire.points[index],b=wire.points[index+1];
  if(!onSegment(point,a,b,.001))return null;
  const length=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
  const halfKerf=Math.max(.36,wire.diameterMm/2+.09);
  const fromA=Math.hypot(point[0]-a[0],point[1]-a[1],point[2]-a[2]);
  if(fromA<halfKerf+EPS||length-fromA<halfKerf+EPS)return null;
  const ratio=halfKerf/length;
  const left:Vec3=[
    point[0]-(b[0]-a[0])*ratio,
    point[1]-(b[1]-a[1])*ratio,
    point[2]-(b[2]-a[2])*ratio,
  ];
  const right:Vec3=[
    point[0]+(b[0]-a[0])*ratio,
    point[1]+(b[1]-a[1])*ratio,
    point[2]+(b[2]-a[2])*ratio,
  ];
  const head:PhysicalWire={...wire,
    points:simplify([...wire.points.slice(0,index+1),left]),
    end:{kind:'open'},
  };
  if(head.points.length<2)return null;
  if(wire.end.kind==='open')return [head];
  const tail:PhysicalWire={
    ...wire,id:newId,
    start:wire.end.anchor,end:{kind:'open'},
    points:simplify([...wire.points.slice(index+1).reverse(),right]),
  };
  return tail.points.length>=2?[head,tail]:null;
}
