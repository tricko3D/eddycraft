import {
  assemblyBoards,PRIMARY_BOARD_ID,
  type BoardDefinition,type BoardEdge,type BoardInstance,type ProjectDocument,
} from './document';

/** Electrical holes stay on the inner grid. Edge rails extend the substrate
 * and carry oblong solder slots and mounting holes, not regular grid holes. */
export const EDGE_RAIL_WIDTH_MM=7.6;
export const FREE_BOARD_GAP_MM=12;
export const BOARD_JOIN_GAP_MM=0.15;
export const BOARD_EDGE_SIDES:readonly BoardEdge[]=['north','east','south','west'];

export function boardPhysicalSize(board:BoardDefinition):[number,number] {
  return [(board.columns+1)*board.pitchMm+(board.edgeTabs?2*EDGE_RAIL_WIDTH_MM:0),
    (board.rows+1)*board.pitchMm];
}
export function rotateBoardVector(x:number,z:number,turns:number):[number,number] {
  const q=((turns%4)+4)%4;
  if(q===1)return [z,-x];
  if(q===2)return [-x,-z];
  if(q===3)return [-z,x];
  return [x,z];
}
export function boardWorldSize(instance:BoardInstance):[number,number] {
  const [w,d]=boardPhysicalSize(instance.definition);
  return instance.rotationQuarterTurns%2?[d,w]:[w,d];
}
export function boardBounds(instance:BoardInstance){
  const [w,d]=boardWorldSize(instance);
  return {left:instance.positionMm[0]-w/2,right:instance.positionMm[0]+w/2,
    top:instance.positionMm[1]-d/2,bottom:instance.positionMm[1]+d/2};
}
export function boardsOverlap(a:BoardInstance,b:BoardInstance,tolerance=0.01):boolean {
  const x=boardBounds(a),y=boardBounds(b);
  return x.left<y.right-tolerance&&y.left<x.right-tolerance&&
    x.top<y.bottom-tolerance&&y.top<x.bottom-tolerance;
}
export function boardCollisionPairs(project:ProjectDocument):[string,string][]{
  const boards=assemblyBoards(project);
  const collisions:[string,string][]=[];
  for(let a=0;a<boards.length;a++)for(let b=a+1;b<boards.length;b++){
    if(boardsOverlap(boards[a],boards[b]))collisions.push([boards[a].id,boards[b].id]);
  }
  return collisions;
}
function localEdge(def:BoardDefinition,edge:BoardEdge):[number,number] {
  const [w,d]=boardPhysicalSize(def);
  if(edge==='north')return [0,-d/2];
  if(edge==='south')return [0,d/2];
  if(edge==='east')return [w/2,0];
  return [-w/2,0];
}
function edgeNormal(edge:BoardEdge):[number,number] {
  return edge==='north'?[0,-1]:edge==='south'?[0,1]:
    edge==='east'?[1,0]:[-1,0];
}
export function boardWorldEdge(instance:BoardInstance,edge:BoardEdge):{
  center:[number,number];normal:[number,number];
} {
  const [lx,lz]=localEdge(instance.definition,edge);
  const [x,z]=rotateBoardVector(lx,lz,instance.rotationQuarterTurns);
  return {center:[instance.positionMm[0]+x,instance.positionMm[1]+z],
    normal:rotateBoardVector(...edgeNormal(edge),instance.rotationQuarterTurns)};
}
export function createAdditionalBoard(project:ProjectDocument,definition:BoardDefinition):BoardInstance{
  const all=assemblyBoards(project);
  const maxRight=Math.max(...all.map(b=>boardBounds(b).right));
  const [w]=boardPhysicalSize(definition);
  return {id:crypto.randomUUID(),definition,positionMm:[maxRight+FREE_BOARD_GAP_MM+w/2,0],
    rotationQuarterTurns:0};
}
export function alignJoinedBoard(
  boards:BoardInstance[],sourceId:string,sourceEdge:BoardEdge,
  targetId:string,targetEdge:BoardEdge,
):BoardInstance[]|null {
  if(sourceId===targetId)return null;
  const source=boards.find(b=>b.id===sourceId);
  const target=boards.find(b=>b.id===targetId);
  if(!source||!target)return null;
  if(source.joinedTo?.boardId===targetId||target.joinedTo?.boardId===sourceId)return null;
  // A board may have one parent, avoiding ambiguous cycles and hidden movements.
  if(target.joinedTo)return null;
  const src=boardWorldEdge(source,sourceEdge);
  let turns:0|1|2|3=target.rotationQuarterTurns;
  for(const q of [0,1,2,3] as const){
    const candidate=rotateBoardVector(...edgeNormal(targetEdge),q);
    if(candidate[0]===-src.normal[0]&&candidate[1]===-src.normal[1]){
      turns=q;break;
    }
  }
  const local=localEdge(target.definition,targetEdge);
  const [ox,oz]=rotateBoardVector(...local,turns);
  const next:BoardInstance={...target,rotationQuarterTurns:turns,
    positionMm:[src.center[0]+src.normal[0]*BOARD_JOIN_GAP_MM-ox,
      src.center[1]+src.normal[1]*BOARD_JOIN_GAP_MM-oz],
    joinedTo:{boardId:sourceId,ownEdge:targetEdge,otherEdge:sourceEdge}};
  if(boards.some(board=>board.id!==targetId&&boardsOverlap(next,board)))return null;
  return boards.map(board=>board.id===targetId?next:board);
}
export function ensureBoardInstances(project:ProjectDocument):BoardInstance[] {
  return assemblyBoards(project).map(board=>({...board}));
}
export function primaryDefinition(project:ProjectDocument):BoardDefinition {
  return assemblyBoards(project).find(b=>b.id===PRIMARY_BOARD_ID)?.definition??
    assemblyBoards(project)[0].definition;
}

/** Keep all non-joined boards in a deterministic row with a constant physical
 * edge gap after a quarter-turn or a board-type change. Joined boards remain
 * anchored, so reflow cannot silently break explicit edge associations. */
export function reflowFloatingBoards(boards:BoardInstance[]):BoardInstance[] {
  if(!boards.length)return [];
  const anchored=new Set<string>([boards[0].id]);
  for(const board of boards){
    if(board.joinedTo){
      anchored.add(board.id);
      anchored.add(board.joinedTo.boardId);
    }
  }
  const fixed=boards.filter(board=>anchored.has(board.id));
  let right=Math.max(...fixed.map(board=>boardBounds(board).right));
  return boards.map(board=>{
    if(anchored.has(board.id))return board;
    const [width]=boardWorldSize(board);
    const next={...board,positionMm:[
      right+FREE_BOARD_GAP_MM+width/2,0,
    ] as [number,number]};
    right=boardBounds(next).right;
    return next;
  });
}
