import {assemblyBoards,type ProjectDocument} from '../document';
import {boardFaceFromCameraY,type BoardProjection} from '../placement-validation';
import {boardContainsLocalXZ,worldToBoardXZ} from './board-frames';
import type {Vec3} from '../geometry';

interface SurfaceHit extends BoardProjection {distance:number}

/** Project a world-space camera ray onto the actual visible face of each
 * substrate. Every board has independent position, rotation and thickness.
 * When no board is hit, continue the chosen board's plane for free staging. */
export function projectRayToBoard(
  project:ProjectDocument,origin:Vec3,direction:Vec3,preferredId:string,
):BoardProjection|null {
  if(![...origin,...direction].every(Number.isFinite)||
     Math.abs(direction[1])<1e-8)return null;
  const boards=assemblyBoards(project);
  const preferred=boards.find(board=>board.id===preferredId)??boards[0];
  const intersect=(board:typeof preferred):SurfaceHit|null=>{
    const side=boardFaceFromCameraY(board.definition,origin[1]);
    const surfaceY=side==='bottom'?-board.definition.thicknessMm:0;
    const distance=(surfaceY-origin[1])/direction[1];
    if(!Number.isFinite(distance)||distance<0)return null;
    const wx=origin[0]+direction[0]*distance;
    const wz=origin[2]+direction[2]*distance;
    const [x,z]=worldToBoardXZ(board,wx,wz);
    return {x,z,side,boardId:board.id,distance};
  };
  const hits=boards
    .map(intersect)
    .filter((hit):hit is SurfaceHit=>Boolean(hit))
    .filter(hit=>{
      const board=boards.find(item=>item.id===hit.boardId)!;
      return boardContainsLocalXZ(board.definition,hit.x,hit.z);
    }).sort((a,b)=>a.distance-b.distance);
  const result=hits.find(hit=>hit.boardId===preferred.id &&
    Math.abs(hit.distance-hits[0].distance)<1e-5)??hits[0]??intersect(preferred);
  if(!result)return null;
  return {x:result.x,z:result.z,side:result.side,boardId:result.boardId};
}
