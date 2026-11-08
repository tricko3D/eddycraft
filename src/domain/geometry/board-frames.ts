import { assemblyBoards, type BoardDefinition, type BoardHole,
  type BoardInstance, type ProjectDocument, holePosition } from '../document';
import { boardPhysicalSize, rotateBoardVector } from '../board-assembly';

/** The sole assembly-world <-> board-local X/Z conversion (millimetres). */
export function boardToWorldXZ(board: BoardInstance, x: number, z: number): [number, number] {
  const [dx, dz] = rotateBoardVector(x, z, board.rotationQuarterTurns);
  return [board.positionMm[0] + dx, board.positionMm[1] + dz];
}
export function worldToBoardXZ(board: BoardInstance, x: number, z: number): [number, number] {
  return rotateBoardVector(x - board.positionMm[0], z - board.positionMm[1],
    -board.rotationQuarterTurns);
}

export function boardContainsLocalXZ(board: BoardDefinition, x: number, z: number): boolean {
  const [width, depth] = boardPhysicalSize(board);
  return Number.isFinite(x) && Number.isFinite(z) &&
    Math.abs(x) <= width / 2 + 1e-4 && Math.abs(z) <= depth / 2 + 1e-4;
}

/** Physical substrate, not the drilled grid. Used for fallback and staging. */
export function boardAtWorldXZ(project: ProjectDocument, x: number, z: number,
  preferredId?: string): BoardInstance | undefined {
  const matches = assemblyBoards(project).filter(board => {
    const [lx, lz] = worldToBoardXZ(board, x, z);
    return boardContainsLocalXZ(board.definition, lx, lz);
  });
  return matches.find(board => board.id === preferredId) ?? matches[0];
}

/** Grid cells extend only half a pitch beyond the outermost drilled holes.
 * The rest of a board's substrate, tabs and mounting margins are not drilled.
 * A pad in a grid cell is eligible to snap to that cell's nearest hole. */
export function drilledHoleAtLocalXZ(board: BoardDefinition, x: number, z: number):
  BoardHole | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const halfW = board.columns * board.pitchMm / 2;
  const halfD = board.rows * board.pitchMm / 2;
  if (Math.abs(x) > halfW + 1e-6 || Math.abs(z) > halfD + 1e-6) return null;
  return {
    column: Math.max(0, Math.min(board.columns - 1,
      Math.round(x / board.pitchMm + (board.columns - 1) / 2))),
    row: Math.max(0, Math.min(board.rows - 1,
      Math.round(z / board.pitchMm + (board.rows - 1) / 2))),
  };
}

/** Compatibility hole address for freely staged poses. Never constrains X/Z. */
export function nearestClampedHole(board: BoardDefinition, x: number, z: number): BoardHole {
  return {
    column: Math.max(0, Math.min(board.columns - 1,
      Math.round(x / board.pitchMm + (board.columns - 1) / 2))),
    row: Math.max(0, Math.min(board.rows - 1,
      Math.round(z / board.pitchMm + (board.rows - 1) / 2))),
  };
}

/** Hole coordinates always originate in the owning board's local grid. */
export function boardHoleWorld(board: BoardInstance, hole: BoardHole): [number, number, number] {
  const [x, y, z] = holePosition(board.definition, hole);
  const [wx, wz] = boardToWorldXZ(board, x, z);
  return [wx, y, wz];
}
