import type {Vec3} from '../../domain/geometry';
import type {ProjectDocument,BoardHole,BoardInstance} from '../../domain/document';
import {assemblyBoards} from '../../domain/document';
import {boardHoleWorld} from '../../domain/geometry/board-frames';
import type {PhysicalWire,WireAnchor} from '../model/wire';
import {equal,orthogonal,simplify} from './geometry';
import {validateConductorGeometry} from './collisions';

/** Destination is a drilled hole on a specific face, never a pixel overlap. */
export function anchorForHole(project:ProjectDocument,hole:BoardHole):WireAnchor|null {
  const board=assemblyBoards(project).find(b=>b.id===(hole.boardId??assemblyBoards(project)[0].id));
  if(!board||!Number.isInteger(hole.row)||!Number.isInteger(hole.column)||
    hole.row<0||hole.column<0||hole.row>=board.definition.rows||
    hole.column>=board.definition.columns)return null;
  return {boardId:board.id,hole:{row:hole.row,column:hole.column},
    face:hole.side??'top'};
}
export function anchorPoint(project:ProjectDocument,anchor:WireAnchor,
  surfaceOffset=.06):Vec3|null {
  const board=assemblyBoards(project).find(b=>b.id===anchor.boardId);
  if(!board)return null;
  const [x,,z]=boardHoleWorld(board,anchor.hole);
  return [x,anchor.face==='top'?surfaceOffset:
    -board.definition.thicknessMm-surfaceOffset,z];
}
export function anchorBoard(project:ProjectDocument,anchor:WireAnchor):BoardInstance|undefined {
  return assemblyBoards(project).find(b=>b.id===anchor.boardId);
}
export interface ConnectionProposal {
  route:PhysicalWire|null;
  reason?:string;
}
/** Prefer an L consistent with heading, then try its perpendicular mirror.
 * Existing bends remain unchanged, with the new material attached to the tip.
 * Insertion/removal of coincident and collinear vertices is deterministic.
 */
export function connectToHole(
  project:ProjectDocument,
  original:PhysicalWire,
  destination:WireAnchor,
  otherWires:readonly PhysicalWire[],
  currentHeading:'x'|'z'='x',
):ConnectionProposal {
  const target=anchorPoint(project,destination);
  if(!target)return {route:null,reason:'Destination hole does not exist'};
  if(original.end.kind!=='open')
    return {route:null,reason:'Reopen the completed endpoint before moving it'};
  const from=original.points.at(-1);
  if(!from)return {route:null,reason:'Missing open conductor end'};
  // A planar connection at a different height requires a final vertical lead.
  const horizontal:Vec3=[target[0],from[1],target[2]];
  const corners:Vec3[]=currentHeading==='x'
    ?[[target[0],from[1],from[2]],[from[0],from[1],target[2]]]
    :[[from[0],from[1],target[2]],[target[0],from[1],from[2]]];
  for(const corner of corners){
    const points=simplify([...original.points,corner,horizontal,target]);
    if(points.length<2||points.some((point,i)=>
      i>0&&!orthogonal(points[i-1],point)))continue;
    const candidate:PhysicalWire={...original,points,
      end:{kind:'connected',anchor:destination}};
    if(!validateConductorGeometry(candidate,otherWires).length)
      return {route:candidate};
  }
  return {route:null,reason:'Both one-bend paths collide or cannot be made orthogonal'};
}
export function detachConnectedEnd(wire:PhysicalWire):PhysicalWire {
  return wire.end.kind==='open'?wire:{...wire,end:{kind:'open'}};
}
/** A vertical push on the underside snaps at a matching valid hole and ends.
 * No step can continue through the board to the opposite face. */
export function undersideUpDestination(project:ProjectDocument,wire:PhysicalWire,
  desiredY:number):WireAnchor|null {
  if(wire.end.kind!=='open')return null;
  const tip=wire.points.at(-1);
  if(!tip)return null;
  const boards=assemblyBoards(project);
  for(const board of boards){
    const [x,,z]=tip;
    for(let row=0;row<board.definition.rows;row++)
      for(let column=0;column<board.definition.columns;column++){
        const [hx,,hz]=boardHoleWorld(board,{row,column});
        if(Math.hypot(hx-x,hz-z)>.05)continue;
        const surface=-board.definition.thicknessMm-.06;
        if(tip[1]<surface && desiredY>=surface)
          return {boardId:board.id,hole:{row,column},face:'bottom'};
      }
  }
  return null;
}
