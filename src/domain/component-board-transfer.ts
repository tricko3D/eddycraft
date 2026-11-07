import { assemblyBoards, type ComponentPlacement, type ProjectDocument } from './document';
import { boardToWorldXZ } from './geometry/board-frames';
import { solvePlacement } from './geometry/snap-solver';

// Existing callers keep these names; all coordinate conversions live in one module.
export { boardAtWorldXZ, boardToWorldXZ, worldToBoardXZ } from './geometry/board-frames';

/** Both browser placement and 3D handles use the same pad-aware world solver.
 * A pad can keep the object snapped even after its anchor has left the board. */
export function componentPlacementAtWorldXZ(
  project: ProjectDocument, initial: ComponentPlacement, x: number, z: number,
  side: ComponentPlacement['side'] = initial.side,
): ComponentPlacement | null {
  const boards = assemblyBoards(project);
  const source = boards.find(board => board.id === (initial.boardId ?? boards[0]?.id));
  if (!source) return null;
  const worldYawDeg = (initial.rotationDeg ?? initial.rotationQuarterTurns * 90) +
    source.rotationQuarterTurns * 90;
  const result = solvePlacement({
    document:project, preferredBoardId:source.id,
    members:[{original:initial,worldPosition:[x,z],worldYawDeg,side}],
  });
  return result.placements[0] ?? null;
}

/** Browser drags may start with an unplaced KiCad component. It receives a
 * transient initial pose; only the resulting placement is persisted on drop. */
export function componentPlacementAtBoardXZ(
  project: ProjectDocument, initial: ComponentPlacement | string,
  targetBoardId: string, x: number, z: number,
  side?: ComponentPlacement['side'],
): ComponentPlacement | null {
  const target = assemblyBoards(project).find(board => board.id === targetBoardId);
  if (!target) return null;
  const original: ComponentPlacement = typeof initial === 'string'
    ? {componentId:initial,boardId:targetBoardId,
      anchorHole:{column:Math.floor(target.definition.columns/2),
        row:Math.floor(target.definition.rows/2)},
      rotationQuarterTurns:0,side:side ?? 'top'}
    : initial;
  const [worldX,worldZ] = boardToWorldXZ(target,x,z);
  return componentPlacementAtWorldXZ(project,original,worldX,worldZ,side ?? original.side);
}
