import { assemblyBoards, holePosition, type BoardHole, type BoardInstance,
  type ComponentPlacement, type ProjectDocument } from '../document';
import { boardAtWorldXZ, boardContainsLocalXZ, boardToWorldXZ, drilledHoleAtLocalXZ,
  nearestClampedHole, worldToBoardXZ } from './board-frames';
import { footprintOf, padOffsetXZ, throughHolePads } from './pad-contacts';

export interface RigidPlacementMember {
  original: ComponentPlacement;
  /** Desired world position of the FOOTPRINT ANCHOR, not its mesh centre. */
  worldPosition: readonly [number, number];
  /** World-facing yaw in degrees, before subtracting a board's orientation. */
  worldYawDeg: number;
  side: ComponentPlacement['side'];
}
export interface SnapRequest {
  document: ProjectDocument;
  members: readonly RigidPlacementMember[];
  /** Previously owning board; avoids oscillation when boards share a seam. */
  preferredBoardId?: string;
  /** Flip keeps exact anchor positions; it is not a translation gesture. */
  snap?: boolean;
}
export interface SnapResult {
  placements: ComponentPlacement[];
  ownerBoardIds: string[];
  state: 'snapped' | 'free' | 'invalid';
  snappedVia?: { componentId: string; padIndex: number; boardId: string; hole: BoardHole };
  diagnostics: string[];
}
interface Candidate {
  memberIndex: number;
  board: BoardInstance;
  padIndex: number;
  hole: BoardHole;
  dx: number; dz: number; distance: number;
}

function candidatesFor(request: SnapRequest, boards: BoardInstance[]): Candidate[] {
  const options: Candidate[] = [];
  request.members.forEach((member, memberIndex) => {
    const footprint = footprintOf(request.document, member.original.componentId);
    const pads = throughHolePads(footprint);
    const [wx, wz] = member.worldPosition;
    for (const board of boards) {
      const [ax, az] = worldToBoardXZ(board, wx, wz);
      if (!pads.length) {
        // No through-hole geometry: retain the documented anchor fallback.
        if (!boardContainsLocalXZ(board.definition, ax, az)) continue;
        const hole = nearestClampedHole(board.definition, ax, az);
        const [hx,,hz] = holePosition(board.definition, hole);
        const [hwx, hwz] = boardToWorldXZ(board, hx, hz);
        const dx = hwx - wx, dz = hwz - wz;
        options.push({memberIndex, board, padIndex:-1, hole, dx, dz,
          distance:Math.hypot(dx, dz)});
        continue;
      }
      for (const { padIndex, pad } of pads) {
        const [px, pz] = padOffsetXZ(footprint!, pad, member.worldYawDeg);
        const pwx = wx + px, pwz = wz + pz;
        const [lx, lz] = worldToBoardXZ(board, pwx, pwz);
        const hole = drilledHoleAtLocalXZ(board.definition, lx, lz);
        if (!hole) continue;
        const [hx,,hz] = holePosition(board.definition, hole);
        const [hwx, hwz] = boardToWorldXZ(board, hx, hz);
        const dx = hwx - pwx, dz = hwz - pwz;
        options.push({memberIndex, board, padIndex, hole, dx, dz,
          distance:Math.hypot(dx, dz)});
      }
    }
  });
  return options;
}

function chooseCandidate(options: Candidate[], preferredBoardId?: string):
  Candidate | undefined {
  options.sort((a, b) => a.distance - b.distance ||
    a.board.id.localeCompare(b.board.id) || a.memberIndex - b.memberIndex ||
    a.padIndex - b.padIndex || a.hole.row - b.hole.row ||
    a.hole.column - b.hole.column);
  const nearest = options[0];
  if (!nearest || !preferredBoardId) return nearest;
  // Sticky board tie-break, NOT an attraction when no pad remains in its grid.
  return options.find(candidate => candidate.board.id === preferredBoardId &&
    candidate.distance <= nearest.distance + 0.12) ?? nearest;
}

function owningBoard(request: SnapRequest, member: RigidPlacementMember,
  memberIndex: number, x: number, z: number,
  boards: BoardInstance[], snapped?: Candidate): BoardInstance {
  if (snapped?.memberIndex === memberIndex) return snapped.board;
  const footprint = footprintOf(request.document, member.original.componentId);
  const pads = throughHolePads(footprint);
  const onBoard = boards.filter(board => pads.length
    ? pads.some(({pad}) => {
      const [px,pz] = padOffsetXZ(footprint!, pad, member.worldYawDeg);
      const [lx,lz] = worldToBoardXZ(board, x + px, z + pz);
      return drilledHoleAtLocalXZ(board.definition, lx, lz) !== null;
    })
    : (() => {
      const [lx,lz] = worldToBoardXZ(board,x,z);
      return boardContainsLocalXZ(board.definition,lx,lz);
    })());
  const preferredId = member.original.boardId ?? boards[0].id;
  return onBoard.find(board => board.id === preferredId) ?? onBoard[0] ??
    boardAtWorldXZ(request.document,x,z,preferredId) ??
    boards.find(board => board.id === preferredId) ?? boards[0];
}

/** One translation from one eligible pad-to-hole pair for the ENTIRE rigid
 * selection. No anchor-based pullback and no independent pad corrections.
 * Diagnostics about lead pitch/drills remain a separate validation concern. */
export function solvePlacement(request: SnapRequest): SnapResult {
  const boards = assemblyBoards(request.document);
  if (!boards.length || request.members.some(member =>
    !Number.isFinite(member.worldPosition[0]) ||
    !Number.isFinite(member.worldPosition[1]) ||
    !Number.isFinite(member.worldYawDeg) ||
    (member.side !== 'top' && member.side !== 'bottom'))) {
    return {placements:[], ownerBoardIds:[], state:'invalid',
      diagnostics:['Invalid component pose or missing board']};
  }
  const winner = request.snap === false ? undefined :
    chooseCandidate(candidatesFor(request,boards), request.preferredBoardId);
  const dx = winner?.dx ?? 0, dz = winner?.dz ?? 0;
  const ownerBoardIds: string[] = [];
  const placements = request.members.map((member,index) => {
    const [wx,wz] = [member.worldPosition[0] + dx,member.worldPosition[1] + dz];
    const owner = owningBoard(request,member,index,wx,wz,boards,winner);
    ownerBoardIds.push(owner.id);
    const [lx,lz] = worldToBoardXZ(owner,wx,wz);
    const anchorHole = nearestClampedHole(owner.definition,lx,lz);
    const [hx,,hz] = holePosition(owner.definition,anchorHole);
    const anchorMatchesHole = Math.hypot(lx-hx,lz-hz) < 1e-5;
    const localYaw = ((member.worldYawDeg - 90 * owner.rotationQuarterTurns) % 360 + 360) % 360;
    return {
      ...member.original, boardId:owner.id, anchorHole,
      freePositionMm:anchorMatchesHole?undefined:[lx,lz] as [number,number],
      rotationQuarterTurns:(Math.round(localYaw/90)%4) as 0|1|2|3,
      rotationDeg:member.original.rotationDeg===undefined?undefined:localYaw,
      side:member.side, stagedByPlaceAll:undefined, stagingReason:undefined,
    };
  });
  return {
    placements, ownerBoardIds, state:winner?'snapped':'free',diagnostics:[],
    snappedVia:winner?{
      componentId:request.members[winner.memberIndex].original.componentId,
      padIndex:winner.padIndex,boardId:winner.board.id,hole:winner.hole,
    }:undefined,
  };
}
