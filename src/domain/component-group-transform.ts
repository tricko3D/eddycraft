import { assemblyBoards, type ComponentPlacement, type ProjectDocument } from './document';
import { rotateBoardVector } from './board-assembly';
import { componentFrame } from './physical-placement';
import { boardToWorldXZ } from './geometry/board-frames';
import { solvePlacement } from './geometry/snap-solver';

export type GroupOperation =
  | {kind:'translate'; dx:number; dz:number}
  | {kind:'rotate'; quarterTurns:number}
  | {kind:'flip'};

/** True footprint-anchor coordinates in the common assembly world plane. */
export function placementWorldXZ(project: ProjectDocument, placement: ComponentPlacement):
  [number,number] {
  const boards = assemblyBoards(project);
  const owner = boards.find(board =>
    board.id === (placement.boardId ?? boards[0].id)) ?? boards[0];
  const [x,,z] = componentFrame(owner.definition,placement).position;
  return boardToWorldXZ(owner,x,z);
}

export function groupCenterXZ(project: ProjectDocument,
  placements: readonly ComponentPlacement[]): [number,number] {
  const points = placements.map(placement => placementWorldXZ(project,placement));
  if (!points.length) return [0,0];
  return [
    points.reduce((sum,point) => sum + point[0],0) / points.length,
    points.reduce((sum,point) => sum + point[1],0) / points.length,
  ];
}

/** Every member supplies pads to the same solver. One translation delta is
 * applied to the whole group; rotation uses the common anchor centroid. */
export function transformComponentGroup(
  project:ProjectDocument, originals:ComponentPlacement[], operation:GroupOperation,
):ComponentPlacement[] {
  if (!originals.length) return [];
  const boards = assemblyBoards(project);
  const [cx,cz] = groupCenterXZ(project,originals);
  const turns = operation.kind === 'rotate'
    ? ((operation.quarterTurns % 4) + 4) % 4 : 0;
  const members = originals.map(original => {
    const owner = boards.find(board =>
      board.id === (original.boardId ?? boards[0].id)) ?? boards[0];
    const [x,z] = placementWorldXZ(project,original);
    let position:[number,number] = [x,z];
    if (operation.kind === 'translate')
      position = [x + operation.dx,z + operation.dz];
    else if (operation.kind === 'rotate') {
      const [rx,rz] = rotateBoardVector(x-cx,z-cz,turns);
      position = [cx+rx,cz+rz];
    }
    return {
      original,worldPosition:position,
      worldYawDeg:(original.rotationDeg ?? original.rotationQuarterTurns*90) +
        owner.rotationQuarterTurns*90 + turns*90,
      side: operation.kind === 'flip'
        ? (original.side === 'top' ? 'bottom' : 'top') as ComponentPlacement['side']
        : original.side,
    };
  });
  return solvePlacement({
    document:project,members,
    preferredBoardId:originals[0].boardId ?? boards[0].id,
    snap:operation.kind !== 'flip',
  }).placements;
}
