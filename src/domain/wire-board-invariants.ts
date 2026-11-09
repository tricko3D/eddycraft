import {assemblyBoards,type BoardInstance,type ProjectDocument} from './document';

/** Soldered wire anchors belong to physical boards, not a global hole grid.
 * Legacy anchors without a board ID belong to the first board. */
export function wiredBoardIds(project:ProjectDocument):Set<string> {
  const primary=assemblyBoards(project)[0].id;
  const ids=new Set<string>();
  for(const wire of project.wires){
    ids.add(wire.start.boardId??primary);
    if(wire.end.kind==='connected')ids.add(wire.end.boardId);
    for(const joint of wire.throughHoles??[])ids.add(joint.boardId??primary);
  }
  return ids;
}

/** World-space wire geometry cannot follow a board frame change yet.
 * Until an explicit wire-transform transaction is implemented, never silently
 * translate, rotate or redrill any substrate carrying a soldered wire. */
export function preservesWiredBoards(project:ProjectDocument,next:readonly BoardInstance[]):boolean {
  const originals=assemblyBoards(project);
  const nextById=new Map(next.map(board=>[board.id,board]));
  for(const id of wiredBoardIds(project)){
    const before=originals.find(board=>board.id===id);
    const after=nextById.get(id);
    if(!before||!after)return false;
    if(before.positionMm[0]!==after.positionMm[0] ||
       before.positionMm[1]!==after.positionMm[1] ||
       before.rotationQuarterTurns!==after.rotationQuarterTurns)return false;
    const a=before.definition,b=after.definition;
    if(a.columns!==b.columns||a.rows!==b.rows||a.pitchMm!==b.pitchMm||
       a.thicknessMm!==b.thicknessMm||a.holeRadiusMm!==b.holeRadiusMm)return false;
  }
  return true;
}
