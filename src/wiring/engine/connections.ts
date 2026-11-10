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
  if(original.start.face!==destination.face)
    return {route:null,reason:'A wire cannot cross from one board face to the other'};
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
/** Join two deliberately selected OPEN wire ends. Both originals have board
 * anchors, so their combined polyline retains an anchored start and an
 * anchored end. This is a real conductor join, not a visual-only crossover.
 */
export function joinOpenWireEnds(
  project:ProjectDocument,
  first:PhysicalWire,second:PhysicalWire,
  otherWires:readonly PhysicalWire[],
  obstacles:readonly ComponentObstacle[]=[],
):ConnectionProposal {
  if(first.id===second.id||first.end.kind!=='open'||second.end.kind!=='open')
    return {route:null,reason:'Both distinct wire ends must be open'};
  if(first.start.face!==second.start.face)
    return {route:null,reason:'Cannot join open ends on opposite board faces'};
  if(Math.abs(first.diameterMm-second.diameterMm)>1e-5)
    return {route:null,reason:'Different wire diameters require a solder junction, not one merged conductor'};
  const a=first.points.at(-1),b=second.points.at(-1);
  if(!a||!b)return {route:null,reason:'Wire end geometry is missing'};
  const backwards=[...second.points].reverse();
  const candidateRoute=(bridge:Vec3[]):PhysicalWire|null=>{
    const points=simplify([...first.points,...bridge,...backwards]);
    if(points.length<2||points.some((p,i)=>
      i>0&&!orthogonal(points[i-1],p)))return null;
    const joined:PhysicalWire={...first,points,
      end:{kind:'connected',anchor:second.start}};
    return validateWireProposal(project,joined,otherWires,obstacles).length
      ?null:joined;
  };
  if(Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])<.04){
    const joined=candidateRoute([]);
    if(joined)return {route:joined};
  }
  const permutations:readonly (readonly [0|1|2,0|1|2,0|1|2])[]=[
    [0,2,1],[2,0,1],[1,0,2],[1,2,0],[0,1,2],[2,1,0],
  ];
  for(const axes of permutations){
    const p:[number,number,number]=[a[0],a[1],a[2]];
    const points:Vec3[]=[];
    for(const axis of axes){
      p[axis]=b[axis];
      points.push([p[0],p[1],p[2]]);
    }
    const joined=candidateRoute(points);
    if(joined)return {route:joined};
  }
  // If the direct paths conflict, bridge ABOVE both open ends rather than
  // allowing the interconnection to traverse the perfboard substrate.
  const sign=first.start.face==='bottom'?-1:1;
  const step=first.diameterMm+second.diameterMm+.2;
  for(let level=1;level<=10;level++){
    const height=sign*(Math.max(sign*a[1],sign*b[1])+level*step);
    const xFirst:Vec3=[b[0],height,a[2]];
    const zFirst:Vec3=[a[0],height,b[2]];
    for(const elbow of [xFirst,zFirst]){
      const joined=candidateRoute([
        [a[0],height,a[2]],elbow,[b[0],height,b[2]],b,
      ]);
      if(joined)return {route:joined};
    }
  }
  return {route:null,reason:'No valid conductor path joins these open ends without a collision'};
}

export function detachConnectedEnd(wire:PhysicalWire):PhysicalWire {
  return wire.end.kind==='open'?wire:{...wire,end:{kind:'open'}};
}
/** Vertical extrusion into a drilled hole terminates at that hole on
 * either face. Clicking a target and dragging into it have identical anchors.
 * Neither gesture can push the conductor through the substrate.
 */
export function approachHoleDestination(project:ProjectDocument,wire:PhysicalWire,
  desiredY:number):WireAnchor|null {
  if(wire.end.kind!=='open')return null;
  const tip=wire.points.at(-1);
  if(!tip)return null;
  const face=wire.start.face;
  const sign=face==='top'?1:-1;
  for(const board of assemblyBoards(project)){
    const surface=face==='top'?.06:-board.definition.thicknessMm-.06;
    if(sign*(tip[1]-surface)<=.001||sign*(desiredY-surface)>0)continue;
    for(let row=0;row<board.definition.rows;row++)
      for(let column=0;column<board.definition.columns;column++){
        const [hx,,hz]=boardHoleWorld(board,{row,column});
        if(Math.hypot(hx-tip[0],hz-tip[2])>.05)continue;
        return {boardId:board.id,hole:{row,column},face};
      }
  }
  return null;
}

/** Compatibility alias for existing geometry callers. */
export const undersideUpDestination=approachHoleDestination;
