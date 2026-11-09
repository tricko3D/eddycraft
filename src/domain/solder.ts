import {assemblyBoards,type BoardHole,type BoardInstance,type ProjectDocument,type WirePath} from './document';
import {solderedSites} from '../wiring/engine/electrical';

/** Physically attached sites only. Geometry never grants an unintended tap. */
export function solderedHoleSites(wire:WirePath):BoardHole[] {
  return [wire.start.hole,...(wire.end.kind==='connected'?[wire.end.anchor.hole]:[])];
}
export function solderedBoardSites(project:ProjectDocument,wire:WirePath):
  {board:BoardInstance;hole:BoardHole}[] {
  const boards=assemblyBoards(project);
  return solderedSites(project,wire).flatMap(contact=>{
    const board=boards.find(item=>item.id===contact.boardId);
    return board?[{board,hole:contact.hole}]:[];
  });
}
