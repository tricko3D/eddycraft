import {
  assemblyBoards,type BoardInstance,type ComponentPlacement,type ProjectDocument,
} from './document';
import {boardPhysicalSize,rotateBoardVector} from './board-assembly';
import {snapComponent} from './placement-validation';

/** Map an X/Z point between the assembly's world coordinates and a specific
 * board's drilled grid. Positive Three.js Y rotations rotate X toward -Z. */
export function boardToWorldXZ(board:BoardInstance,x:number,z:number):[number,number] {
  const [dx,dz]=rotateBoardVector(x,z,board.rotationQuarterTurns);
  return [board.positionMm[0]+dx,board.positionMm[1]+dz];
}
export function worldToBoardXZ(board:BoardInstance,x:number,z:number):[number,number] {
  return rotateBoardVector(x-board.positionMm[0],z-board.positionMm[1],
    -board.rotationQuarterTurns);
}

/** Only transfer ownership while over the physical outline of another board.
 * In the gap, retain the source board so free-floating placements remain
 * possible. Prefer the source when two boards touch at an edge. */
export function boardAtWorldXZ(
  project:ProjectDocument,x:number,z:number,preferredId?:string,
):BoardInstance|undefined {
  const matches=assemblyBoards(project).filter(board=>{
    const [bx,bz]=worldToBoardXZ(board,x,z);
    const [w,d]=boardPhysicalSize(board.definition);
    const eps=0.0001;
    return Math.abs(bx)<=w/2+eps && Math.abs(bz)<=d/2+eps;
  });
  return matches.find(b=>b.id===preferredId)??matches[0];
}

/** Dragging across board boundaries must update the physical board owner and
 * translate the 3D world position into that board's local hole coordinates.
 * The component keeps its visual world-facing orientation, even when target
 * and source boards have different quarter-turn rotations. */
export function componentPlacementAtWorldXZ(
  project:ProjectDocument,initial:ComponentPlacement,x:number,z:number,
  side:ComponentPlacement['side']=initial.side,
):ComponentPlacement|null {
  const boards=assemblyBoards(project);
  const source=boards.find(b=>b.id===(initial.boardId??boards[0]?.id));
  if(!source||!Number.isFinite(x)||!Number.isFinite(z))return null;
  const target=boardAtWorldXZ(project,x,z,source.id)??source;
  const [localX,localZ]=worldToBoardXZ(target,x,z);
  const facing=(initial.rotationDeg??initial.rotationQuarterTurns*90)
    +source.rotationQuarterTurns*90;
  const localFacing=((facing-target.rotationQuarterTurns*90)%360+360)%360;
  const turns=(Math.round(localFacing/90)%4) as 0|1|2|3;
  const snapped=snapComponent(target.definition,initial.componentId,
    localX,localZ,side,turns);
  if(!snapped)return null;
  return {...initial,...snapped,boardId:target.id,
    rotationDeg:initial.rotationDeg===undefined?undefined:localFacing,
    // New placement decisions replace old automated staging annotations.
    stagedByPlaceAll:undefined,stagingReason:undefined};
}

/** Browser drag projection already knows its target board and local XY.
 * Convert back into world-space, then use the same transfer semantics as
 * the 3D movement gizmo. */
export function componentPlacementAtBoardXZ(
  project:ProjectDocument,initial:ComponentPlacement,
  targetBoardId:string,x:number,z:number,
  side:ComponentPlacement['side']=initial.side,
):ComponentPlacement|null {
  const target=assemblyBoards(project).find(board=>board.id===targetBoardId);
  if(!target)return null;
  const [worldX,worldZ]=boardToWorldXZ(target,x,z);
  return componentPlacementAtWorldXZ(project,initial,worldX,worldZ,side);
}
