import type {Vec3} from '../../domain/geometry';
import type {ProjectDocument,BoardHole,BoardInstance} from '../../domain/document';
import {assemblyBoards} from '../../domain/document';
import {boardHoleWorld} from '../../domain/geometry/board-frames';
import type {PhysicalWire,WireAnchor} from '../model/wire';
import {orthogonal,simplify} from './geometry';
import {validateWireProposal,type ComponentObstacle} from './collisions';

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
  obstacles:readonly ComponentObstacle[]=[],
):ConnectionProposal {
  const target=anchorPoint(project,destination);
  if(!target)return {route:null,reason:'Destination hole does not exist'};
  if(original.end.kind!=='open')
    return {route:null,reason:'Reopen the completed endpoint before moving it'};
  const from=original.points.at(-1);
  if(!from)return {route:null,reason:'Missing open conductor end'};
  const all=original.points;
  const board=anchorBoard(project,destination);
  if(!board)return {route:null,reason:'Destination board does not exist'};
  const surface=destination.face==='top'?.06:-board.definition.thicknessMm-.06;
  const sign=destination.face==='top'?1:-1;
  const clearance=(original.diameterMm/2+.12);
  const safeHeight=(y:number)=>sign*(y-surface)>clearance;
  const bases:Vec3[][]=[all];
  // A descending free lead is provisional until the user connects it.
  // Ending at that low tip often forces a *horizontal* conductor through
  // the board. Backtrack only the dangling final segment(s), preserving
  // the anchored origin and all untouched earlier geometry.
  for(let removed=1;removed<=2&&all.length-removed>=2;removed++){
    const prev=all[all.length-removed-1];
    const next=all[all.length-removed];
    const low=!safeHeight(next[1]);
    const previousHigher=sign*(prev[1]-next[1])>1e-5;
    if(!low&&!previousHigher)break;
    const tail=all.slice(0,all.length-removed);
    if(tail.length>=2)bases.push(tail);
  }
  const tryRoute=(points:Vec3[]):PhysicalWire|null=>{
    const normalized=simplify(points);
    if(normalized.length<2||normalized.some((point,i)=>
      i>0&&!orthogonal(normalized[i-1],point)))return null;
    const candidate:PhysicalWire={...original,points:normalized,
      end:{kind:'connected',anchor:destination}};
    return validateWireProposal(project,candidate,otherWires,obstacles).length?null:candidate;
  };
  const step=Math.max(original.diameterMm+.12,.66);
  for(const base of bases){
    const tip=base.at(-1)!;
    // When the free end is already directly above the pad, completing its
    // terminal lead must not create an unnecessary self-crossing elbow.
    if(Math.hypot(tip[0]-target[0],tip[2]-target[2])<.04){
      const direct=tryRoute([...base,target]);
      if(direct)return {route:direct};
    }
    const heights=[tip[1]];
    const requiredHeight=surface+sign*(clearance+step);
    if(!safeHeight(tip[1]))heights.push(requiredHeight);
    for(let levels=1;levels<=12;levels++)
      heights.push(sign*(Math.max(sign*tip[1],sign*requiredHeight)+levels*step));
    for(const y of heights){
      // The two valid Manhattan orientations are tried without modifying
      // the rest of the wire. If elevated, lift *before* moving sideways;
      // the final descent is confined to the actual drilled destination.
      const raise:Vec3=[tip[0],y,tip[2]];
      const xFirst:Vec3=[target[0],y,tip[2]];
      const zFirst:Vec3=[tip[0],y,target[2]];
      const landing:Vec3=[target[0],y,target[2]];
      const candidates=currentHeading==='x'?[xFirst,zFirst]:[zFirst,xFirst];
      for(const corner of candidates){
        const route=tryRoute([...base,raise,corner,landing,target]);
        if(route)return {route};
      }
    }
  }
  return {route:null,
    reason:'No valid physical connection found. Check the terminal lead, board clearance, and nearby component bounds.'};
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
