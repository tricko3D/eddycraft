import {assemblyBoards, type BoardHole, type BoardInstance, type ProjectDocument, type WirePath} from './document';
import {routeThroughHoles} from './route-drag';

/**
 * Holes physically occupied by solder.
 * The wire's starting terminal always has solder on both faces, and explicit
 * pass-through holes add further sites. Repeated references are deduplicated.
 *
 * A solder site is physical construction data for rendering only. It does not
 * imply connectivity between independent electrical nets.
 */
export function solderedHoleSites(wire: WirePath): BoardHole[] {
  const sites = new Map<string, BoardHole>();
  for (const hole of [wire.start.hole, ...(wire.throughHoles ?? []).map(joint => joint.hole)]) {
    sites.set(`${hole.column}:${hole.row}`, hole);
  }
  return [...sites.values()];
}

/** Board-specific solder sites; (column,row) is not globally unique. */
export function solderedBoardSites(project: ProjectDocument, wire: WirePath):
  {board: BoardInstance; hole: BoardHole}[] {
  const boards = assemblyBoards(project);
  const primary = boards[0];
  const sites = new Map<string, {board: BoardInstance; hole: BoardHole}>();
  const add = (id: string | undefined, hole: BoardHole) => {
    const board = boards.find(item => item.id === (id ?? primary.id));
    if (board) sites.set(`${board.id}:${hole.column}:${hole.row}`, {board, hole});
  };
  add(wire.start.boardId, wire.start.hole);
  if(wire.end.kind==='connected')add(wire.end.boardId,wire.end.hole);
  for (const joint of routeThroughHoles(wire,project)) add(joint.boardId, joint.hole);
  for (const junction of project.junctions ?? [])
    if (junction.kind === 'solderedHole' && junction.wireIds.includes(wire.id))
      add(junction.boardId, junction.hole);
  return [...sites.values()];
}
