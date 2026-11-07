import {assemblyBoards,type ComponentPlacement,type ProjectDocument} from '../document';

/** A placed component's physical owner is ALWAYS its placement, including
 * legacy placements without boardId (which belong to the primary board).
 * Destination assignments only govern components without a placement. */
export function componentBoardOwner(project:ProjectDocument,componentId:string):string {
  const boards=assemblyBoards(project);
  const primary=boards[0].id;
  const placement=project.placements?.find(p=>p.componentId===componentId);
  if(placement)return validOwner(boards,placement.boardId)??primary;
  return validOwner(boards,project.componentBoardAssignments?.[componentId])??primary;
}
function validOwner(boards:ReturnType<typeof assemblyBoards>,id:string|undefined):
  string|undefined {
  return id&&boards.some(board=>board.id===id)?id:undefined;
}

/** Resolves persisted duplicate ownership without changing component poses or
 * the legacy primary-board geometry. Unplaced destinations are untouched.
 * Repeated normalization is referentially stable, so document dirty state
 * does not change merely because a loader checked this invariant. */
export function normalizeBoardOwnership(project:ProjectDocument):ProjectDocument {
  const assignments=project.componentBoardAssignments;
  if(!assignments)return project;
  let next:Record<string,string>|undefined;
  for(const placement of project.placements??[]){
    if(assignments[placement.componentId]===undefined)continue;
    const correct=componentBoardOwner(project,placement.componentId);
    if(assignments[placement.componentId]===correct)continue;
    if(!next)next={...assignments};
    next[placement.componentId]=correct;
  }
  return next?{...project,componentBoardAssignments:next}:project;
}

/** Physical transforms must not take an unplaced destination assignment for a
 * component that has already been mounted. */
export function placedOwner(project:ProjectDocument,placement:ComponentPlacement):string {
  return validOwner(assemblyBoards(project),placement.boardId) ??
    assemblyBoards(project)[0].id;
}
