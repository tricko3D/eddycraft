import {
  assemblyBoards,holePosition,type ComponentPlacement,type ProjectDocument,
} from './document';
import {rotateBoardVector} from './board-assembly';
import {boardAtWorldXZ,boardToWorldXZ,worldToBoardXZ} from './component-board-transfer';
import {componentFrame} from './physical-placement';
import {nearestBoardHole} from './placement-validation';

export type GroupOperation =
  |{kind:'translate';dx:number;dz:number}
  |{kind:'rotate';quarterTurns:number}
  |{kind:'flip'};

/** True footprint-anchor coordinates in the common assembly world plane. */
export function placementWorldXZ(project:ProjectDocument,p:ComponentPlacement):
  [number,number] {
  const boards=assemblyBoards(project);
  const board=boards.find(b=>b.id===(p.boardId??boards[0].id))??boards[0];
  const [x,,z]=componentFrame(board.definition,p).position;
  return boardToWorldXZ(board,x,z);
}

export function groupCenterXZ(project:ProjectDocument,placements:ComponentPlacement[]):
  [number,number] {
  const points=placements.map(p=>placementWorldXZ(project,p));
  if(!points.length)return [0,0];
  return [points.reduce((n,p)=>n+p[0],0)/points.length,
    points.reduce((n,p)=>n+p[1],0)/points.length];
}

/** Apply a rigid transform, then choose ONE common translation snap from any
 * member currently over a board. We deliberately do not round every item
 * separately, which would destroy the group's relative spacing. */
export function transformComponentGroup(
  project:ProjectDocument,originals:ComponentPlacement[],operation:GroupOperation,
):ComponentPlacement[] {
  if(!originals.length)return [];
  const boards=assemblyBoards(project);
  const [cx,cz]=groupCenterXZ(project,originals);
  const turns=operation.kind==='rotate'
    ?((operation.quarterTurns%4)+4)%4:0;
  let positions=originals.map(p=>{
    const [x,z]=placementWorldXZ(project,p);
    if(operation.kind==='translate')
      return [x+operation.dx,z+operation.dz] as [number,number];
    if(operation.kind==='rotate'){
      const [rx,rz]=rotateBoardVector(x-cx,z-cz,turns);
      return [cx+rx,cz+rz] as [number,number];
    }
    return [x,z] as [number,number];
  });
  if(operation.kind!=='flip'){
    const possibilities=positions.map(([wx,wz],i)=>{
      const original=originals[i];
      const preferred=original.boardId??boards[0].id;
      const board=boardAtWorldXZ(project,wx,wz,preferred);
      if(!board)return null;
      const [lx,lz]=worldToBoardXZ(board,wx,wz);
      const nearest=nearestBoardHole(board.definition,lx,lz);
      if(!nearest)return null;
      const [hx,,hz]=holePosition(board.definition,nearest);
      const [snapX,snapZ]=boardToWorldXZ(board,hx,hz);
      return {offset:[snapX-wx,snapZ-wz] as [number,number],
        length:Math.hypot(snapX-wx,snapZ-wz)};
    }).filter((p):p is NonNullable<typeof p>=>Boolean(p));
    if(possibilities.length){
      possibilities.sort((a,b)=>a.length-b.length);
      const [dx,dz]=possibilities[0].offset;
      positions=positions.map(([x,z])=>[x+dx,z+dz] as [number,number]);
    }
  }
  return originals.map((original,i)=>{
    const [wx,wz]=positions[i];
    const oldBoard=boards.find(b=>b.id===(original.boardId??boards[0].id))??boards[0];
    const target=boardAtWorldXZ(project,wx,wz,oldBoard.id)??oldBoard;
    const [localX,localZ]=worldToBoardXZ(target,wx,wz);
    const hole=nearestBoardHole(target.definition,localX,localZ);
    const [snapX,,snapZ]=hole?holePosition(target.definition,hole):[0,0,0];
    const snapped=Boolean(hole&&Math.hypot(localX-snapX,localZ-snapZ)<.02);
    const fallback={column:Math.max(0,Math.min(target.definition.columns-1,
      Math.round(localX/target.definition.pitchMm+(target.definition.columns-1)/2))),
      row:Math.max(0,Math.min(target.definition.rows-1,
        Math.round(localZ/target.definition.pitchMm+(target.definition.rows-1)/2)))};
    const globalFacing=(original.rotationDeg??original.rotationQuarterTurns*90)
      +oldBoard.rotationQuarterTurns*90+turns*90;
    const localFacing=((globalFacing-target.rotationQuarterTurns*90)%360+360)%360;
    return {...original,boardId:target.id,
      anchorHole:snapped?hole!:fallback,
      freePositionMm:snapped?undefined:[localX,localZ] as [number,number],
      rotationQuarterTurns:(Math.round(localFacing/90)%4) as 0|1|2|3,
      rotationDeg:original.rotationDeg===undefined?undefined:localFacing,
      side:(operation.kind==='flip'
        ?(original.side==='top'?'bottom':'top'):original.side) as ComponentPlacement['side'],
      stagedByPlaceAll:undefined,stagingReason:undefined,
    };
  });
}
