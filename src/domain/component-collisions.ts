import {assemblyBoards,type ComponentPlacement,type ProjectDocument} from './document';
import {drilledHoles,isStagedOffBoard,placementExtent,placementFootprint} from './placement-validation';

export interface ComponentCollision {
  firstId:string;
  secondId:string;
  kind:'footprint-overlap'|'shared-drilled-hole';
}

/** Conservative footprint-based physical collision candidates.
 * Same-face component envelopes and shared drilled holes are checked only
 * within their own physical board. This is not an exact mesh collision solver.
 * Both participants are returned so both can be highlighted in the assembly.
 */
export function componentCollisionPairs(project:ProjectDocument):ComponentCollision[] {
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
  return result;
}

/** For UI highlighting, unique IDs in stable order, with staggered phases. */
export function collidingComponentIds(project:ProjectDocument):string[] {
  const ids=new Set<string>();
  for(const pair of componentCollisionPairs(project)){
    ids.add(pair.firstId);
    ids.add(pair.secondId);
  }
  return [...ids].sort();
}
