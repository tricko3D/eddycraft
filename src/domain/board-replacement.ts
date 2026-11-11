import {
  assemblyBoards,holePosition,type BoardDefinition,type BoardHole,
  type BoardInstance,type ComponentPlacement,type ElectricalJunction,
  type ProjectDocument,
} from './document';
import {boardContainsLocalXZ,boardHoleWorld,worldToBoardXZ} from './geometry/board-frames';
import {validateBoardGeometry} from '../wiring/engine/collisions';
import type {PhysicalWire,WireAnchor} from '../wiring/model/wire';

const HOLE_TOLERANCE_MM=0.05;
const CONTACT_TOLERANCE_MM=0.06;

function holeAtPhysicalPosition(board:BoardInstance,x:number,z:number):BoardHole|null {
  const [localX,localZ]=worldToBoardXZ(board,x,z);
  const column=Math.round(localX/board.definition.pitchMm+(board.definition.columns-1)/2);
  const row=Math.round(localZ/board.definition.pitchMm+(board.definition.rows-1)/2);
  if(column<0||row<0||column>=board.definition.columns||row>=board.definition.rows)
    return null;
  const hole={column,row};
  const [hx,,hz]=boardHoleWorld(board,hole);
  return Math.hypot(hx-x,hz-z)<=HOLE_TOLERANCE_MM?hole:null;
}
function clampedHole(board:BoardDefinition,x:number,z:number):BoardHole{
  return {
    column:Math.max(0,Math.min(board.columns-1,
      Math.round(x/board.pitchMm+(board.columns-1)/2))),
    row:Math.max(0,Math.min(board.rows-1,
      Math.round(z/board.pitchMm+(board.rows-1)/2))),
  };
}
/** Changing a board's drilled grid does not change the physical location of
 * already placed components. Those without a matching hole become free poses. */
function remapPlacement(before:BoardInstance,after:BoardInstance,p:ComponentPlacement):
  ComponentPlacement {
  if(p.freePositionMm)return p;
  const [x,,z]=holePosition(before.definition,p.anchorHole);
  const [worldX,,worldZ]=boardHoleWorld(before,p.anchorHole);
  const hole=holeAtPhysicalPosition(after,worldX,worldZ);
  if(hole)return {...p,anchorHole:hole,freePositionMm:undefined};
  return {...p,anchorHole:clampedHole(after.definition,x,z),
    freePositionMm:[x,z]};
}
function contactPoint(project:ProjectDocument,anchor:WireAnchor):
  [number,number,number]|null{
  const board=assemblyBoards(project).find(item=>item.id===anchor.boardId);
  if(!board||anchor.hole.column<0||anchor.hole.row<0||
    anchor.hole.column>=board.definition.columns||
    anchor.hole.row>=board.definition.rows)return null;
  const [x,,z]=boardHoleWorld(board,anchor.hole);
  return [x,anchor.face==='top'?0.06:-board.definition.thicknessMm-0.06,z];
}
function remapAnchor(after:ProjectDocument,anchor:WireAnchor,point:readonly number[]):
  WireAnchor|null{
  const board=assemblyBoards(after).find(item=>item.id===anchor.boardId);
  if(!board)return null;
  const hole=holeAtPhysicalPosition(board,point[0],point[2]);
  if(!hole)return null;
  const candidate={...anchor,hole};
  const expected=contactPoint(after,candidate);
  if(!expected||Math.hypot(expected[0]-point[0],
    expected[1]-point[1],expected[2]-point[2])>CONTACT_TOLERANCE_MM)return null;
  return candidate;
}
function remapWire(before:ProjectDocument,after:ProjectDocument,wire:PhysicalWire):
  PhysicalWire|null {
  // Validate the original endpoints before attempting a physical remap.
  const first=contactPoint(before,wire.start);
  const last=wire.end.kind==='connected'?contactPoint(before,wire.end.anchor):null;
  const endpointDistance=(point:readonly number[],expected:readonly number[])=>
    Math.hypot(point[0]-expected[0],point[1]-expected[1],point[2]-expected[2]);
  if(!first||endpointDistance(wire.points[0],first)>CONTACT_TOLERANCE_MM||
    (wire.end.kind==='connected'&&
      (!last||endpointDistance(wire.points[wire.points.length-1],last)>
        CONTACT_TOLERANCE_MM)))return null;

  const start=remapAnchor(after,wire.start,wire.points[0]);
  if(!start)return null;
  let end=wire.end;
  if(wire.end.kind==='connected'){
    const anchor=remapAnchor(after,wire.end.anchor,wire.points[wire.points.length-1]);
    if(!anchor)return null;
    end={kind:'connected',anchor};
  }
  let solderBridgeStart=wire.solderBridgeStart;
  if(solderBridgeStart){
    const oldPoint=contactPoint(before,solderBridgeStart);
    if(!oldPoint)return null;
    const next=remapAnchor(after,solderBridgeStart,oldPoint);
    if(!next)return null;
    solderBridgeStart=next;
  }
  const next={...wire,start,end,...(solderBridgeStart?{solderBridgeStart}:{})};
  return validateBoardGeometry(after,next).length?null:next;
}
function remapJunction(before:ProjectDocument,after:ProjectDocument,
  joint:ElectricalJunction,remaining:Set<string>):ElectricalJunction|null {
  if(joint.wireIds.some(id=>!remaining.has(id)))return null;
  if(joint.kind==='solderedTap')return joint.wireIds.length>=2?joint:null;
  const original=assemblyBoards(before).find(b=>b.id===joint.boardId);
  const next=assemblyBoards(after).find(b=>b.id===joint.boardId);
  if(!original||!next)return null;
  if(joint.hole.column>=original.definition.columns||
    joint.hole.row>=original.definition.rows)return null;
  const [x,,z]=boardHoleWorld(original,joint.hole);
  const hole=holeAtPhysicalPosition(next,x,z);
  return hole?{...joint,hole}:null;
}

/** One atomic board-type substitution. Wires are never stretched, translated,
 * or attached to fictional holes. Components keep their existing physical poses.
 * Other board instances must not reflow, since that would move unrelated wiring. */
export function replaceBoardDefinition(project:ProjectDocument,id:string,
  definition:BoardDefinition):{document:ProjectDocument;removedWires:number;
    outsideComponents:number}|null {
  const boards=assemblyBoards(project);
  const original=boards.find(b=>b.id===id);
  if(!original)return null;
  const updatedBoards=boards.map(board=>board.id===id?{...board,definition}:board);
  const updated=updatedBoards.find(b=>b.id===id)!;
  const placements=(project.placements??[]).map(p=>
    (p.boardId??boards[0].id)===id?remapPlacement(original,updated,p):p);
  const next:ProjectDocument={...project,
    board:id===boards[0].id?definition:project.board,
    boardInstances:updatedBoards,placements};
  const wires=project.wires.flatMap(wire=>{
    const candidate=remapWire(project,next,wire);
    return candidate?[candidate]:[];
  });
  const kept=new Set(wires.map(wire=>wire.id));
  const junctions=project.junctions?.flatMap(joint=>{
    const candidate=remapJunction(project,next,joint,kept);
    return candidate?[candidate]:[];
  });
  const outsideComponents=placements.filter(p=>{
    if((p.boardId??boards[0].id)!==id)return false;
    const [x,z]=p.freePositionMm??(()=>{
      const [hx,,hz]=holePosition(definition,p.anchorHole);return [hx,hz] as [number,number];
    })();
    return !boardContainsLocalXZ(definition,x,z);
  }).length;
  return {document:{...next,wires,junctions},
    removedWires:project.wires.length-wires.length,outsideComponents};
}
