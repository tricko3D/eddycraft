import {assemblyBoards,type ComponentPlacement,type ProjectDocument} from './document';
import {drilledHoles,isStagedOffBoard,placementExtent,placementFootprint} from './placement-validation';
import {modelCollisionPairs} from './mesh-collisions';
import type {ModelRecord} from '../viewport/model-assets';

export interface ComponentCollision {
  firstId:string;
  secondId:string;
  kind:'footprint-overlap'|'shared-drilled-hole'|'mesh-intersection';
}

/** Conservative footprint-based physical collision candidates.
 * Same-face component envelopes and shared drilled holes are checked only
 * within their own physical board. This is not an exact mesh collision solver.
 * Both participants are returned so both can be highlighted in the assembly.
 */
export function componentCollisionPairs(project:ProjectDocument,
  records:Record<string,ModelRecord>={}):ComponentCollision[] {
  const boards=assemblyBoards(project);
  const primary=boards[0]?.id;
  const placements=project.placements??[];
  const result:ComponentCollision[]=[];
  const holeKey=(h:{column:number;row:number})=>`${h.column}:${h.row}`;
  for(let i=0;i<placements.length;i++){
    const a=placements[i];
    const boardId=a.boardId??primary;
    const board=boards.find(item=>item.id===boardId)?.definition;
    if(!board)continue;
    const aFootprint=placementFootprint(project,a.componentId);
    if(!aFootprint)continue;
    const aExtent=placementExtent(board,a,aFootprint);
    const aStaged=isStagedOffBoard(board,a);
    const aHoles=aStaged?new Set<string>():new Set(
      drilledHoles(board,a,aFootprint).map(holeKey));
    for(let j=i+1;j<placements.length;j++){
      const b=placements[j];
      if((b.boardId??primary)!==boardId)continue;
      const bFootprint=placementFootprint(project,b.componentId);
      if(!bFootprint)continue;
      const bExtent=placementExtent(board,b,bFootprint);
      const overlaps=a.side===b.side
        && aExtent.left<bExtent.right && bExtent.left<aExtent.right
        && aExtent.top<bExtent.bottom && bExtent.top<aExtent.bottom;
      const sharesHole=!aStaged&&!isStagedOffBoard(board,b)
        && drilledHoles(board,b,bFootprint)
          .some(h=>aHoles.has(holeKey(h)));
      if(overlaps||sharesHole)result.push({
        firstId:a.componentId,secondId:b.componentId,
        kind:overlaps?'footprint-overlap':'shared-drilled-hole',
      });
    }
  }
  // The 3D body can overhang its KiCad courtyard or a footprint may not
  // describe an enclosure's true exterior. BVH triangle intersection adds
  // those contacts while the original physical hole/envelope checks remain.
  const seen=new Set(result.map(p=>[p.firstId,p.secondId].sort().join(':')));
  for(const [firstId,secondId] of modelCollisionPairs(project,records)){
    const key=[firstId,secondId].sort().join(':');
    if(seen.has(key))continue;
    result.push({firstId,secondId,kind:'mesh-intersection'});
    seen.add(key);
  }
  return result;
}

/** For UI highlighting, unique IDs in stable order, with staggered phases. */
export function collidingComponentIds(project:ProjectDocument,
  records:Record<string,ModelRecord>={}):string[] {
  const ids=new Set<string>();
  for(const pair of componentCollisionPairs(project,records)){
    ids.add(pair.firstId);
    ids.add(pair.secondId);
  }
  return [...ids].sort();
}
