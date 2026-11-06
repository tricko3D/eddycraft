import {
  holePosition, type BoardDefinition, type BoardHole, type ComponentPlacement,
  type PhysicalFootprint, type ProjectDocument,
} from './document';
import { componentFrame, padWorldPositionForPad } from './physical-placement';

export interface PlacementValidation {
  /** Hard geometry failures. Warnings describe questionable but manually
   * permitted placements, without claiming an electrical DRC result. */
  errors: string[];
  warnings: string[];
  canPlace: boolean;
}

export interface BoardProjection {
  x: number;
  z: number;
  side: ComponentPlacement['side'];
}

/** Camera under the substrate mounts on B.Cu, never inside or above the board. */
export function boardFaceFromCameraY(board:BoardDefinition,cameraY:number):'top'|'bottom' {
  return cameraY < -board.thicknessMm/2 ? 'bottom' : 'top';
}

export const PAD_SNAP_TOLERANCE_MM = 0.2;
const BODY_CLEARANCE_MM = 0.3;

export function nearestBoardHole(board: BoardDefinition, x: number, z: number): BoardHole | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const column = Math.round(x / board.pitchMm + (board.columns - 1) / 2);
  const row = Math.round(z / board.pitchMm + (board.rows - 1) / 2);
  if (column < 0 || row < 0 || column >= board.columns || row >= board.rows) return null;
  return { column, row };
}

/** Uses the footprint anchor pad. No GLB center offsets or approximation from
 * a rendered model should affect snapping. */
export function snapComponent(
  board: BoardDefinition, componentId: string, x: number, z: number,
  side: ComponentPlacement['side'], rotationQuarterTurns: 0 | 1 | 2 | 3,
): ComponentPlacement | null {
  const anchorHole = nearestBoardHole(board,x,z);
  return anchorHole ? { componentId, anchorHole, side, rotationQuarterTurns } : null;
}

export function placementFootprint(
  project: ProjectDocument, componentId: string,
): PhysicalFootprint | undefined {
  const c = project.kicad?.components.find(component => component.id === componentId);
  return c ? project.kicad?.footprints?.[c.footprint] : undefined;
}

function pointInBoard(board: BoardDefinition, x: number, z: number, margin = 0): boolean {
  return Math.abs(x) <= (board.columns + 1) * board.pitchMm / 2 - margin
      && Math.abs(z) <= (board.rows + 1) * board.pitchMm / 2 - margin;
}

export interface Extent {
  left: number; top: number; right: number; bottom: number;
}

/** Conservative 2D courtyard/fabrication envelope. This is not a 3D mesh
 * collision test, and must never be presented as one. */
export function placementExtent(
  board: BoardDefinition, placement: ComponentPlacement,
  footprint?: PhysicalFootprint,
): Extent {
  const frame = componentFrame(board, placement, footprint);
  const rect = footprint?.boundsMm ?? [-1.27,-1.27,1.27,1.27];
  const [left,top,right,bottom] = rect;
  const corners: [number,number][] = [
    [left,top],[left,bottom],[right,bottom],[right,top],
  ];
  const c = Math.cos(frame.rotationY), s = Math.sin(frame.rotationY);
  const positions = corners.map(([x,z]) => {
    const dx = x-frame.anchor[0], dz = z-frame.anchor[1];
    return [frame.position[0]+dx*c+dz*s,frame.position[2]-dx*s+dz*c];
  });
  return {
    left: Math.min(...positions.map(p=>p[0])),
    right: Math.max(...positions.map(p=>p[0])),
    top: Math.min(...positions.map(p=>p[1])),
    bottom: Math.max(...positions.map(p=>p[1])),
  };
}
function overlap(a: Extent, b: Extent, clearance = 0): boolean {
  return a.left < b.right+clearance && b.left < a.right+clearance
    && a.top < b.bottom+clearance && b.top < a.bottom+clearance;
}
function key(hole: BoardHole): string { return `${hole.column},${hole.row}`; }

/** Through-hole occupancy shared by top and underside. The closest drilled
 * perfboard hole must be within 0.2 mm of each through-hole pad center. */
export function drilledHoles(
  board: BoardDefinition, placement: ComponentPlacement,
  footprint: PhysicalFootprint,
): BoardHole[] {
  const result: BoardHole[] = [];
  for (const pad of footprint.pads) {
    if (!pad.drillMm) continue;
    const world = padWorldPositionForPad(board,placement,footprint,pad);
    if (!world) continue;
    const nearest = nearestBoardHole(board,world[0],world[2]);
    if (!nearest) continue;
    const pos = holePosition(board,nearest);
    if (Math.hypot(world[0]-pos[0],world[2]-pos[2]) <= PAD_SNAP_TOLERANCE_MM) result.push(nearest);
  }
  return result;
}

export function validatePlacement(
  project: ProjectDocument, candidate: ComponentPlacement,
): PlacementValidation {
  const { board } = project;
  const errors: string[] = [], warnings: string[] = [];
  const component = project.kicad?.components.find(c => c.id === candidate.componentId);
  if (!component) {
    return { errors: ['Unknown component'], warnings: [], canPlace: false };
  }
  const hole = candidate.anchorHole;
  if (!Number.isInteger(hole.column) || !Number.isInteger(hole.row)
      || hole.column < 0 || hole.row < 0
      || hole.column >= board.columns || hole.row >= board.rows) {
    return { errors: ['Anchor is outside the board'], warnings: [], canPlace: false };
  }
  if (![0,1,2,3].includes(candidate.rotationQuarterTurns) ||
    (candidate.side !== 'top' && candidate.side !== 'bottom')) {
    return { errors: ['Unsupported orientation'], warnings: [], canPlace: false };
  }

  const footprint = placementFootprint(project,candidate.componentId);
  if (!footprint) {
    warnings.push('Footprint geometry unavailable; pad alignment cannot be verified');
  } else {
    const bounds = placementExtent(board,candidate,footprint);
    const halfW = (board.columns+1)*board.pitchMm/2;
    const halfD = (board.rows+1)*board.pitchMm/2;
    if (bounds.left < -halfW || bounds.right > halfW
        || bounds.top < -halfD || bounds.bottom > halfD)
      warnings.push('Component outline extends beyond board edges');

    const assigned = new Set<string>();
    for (const pad of footprint.pads.filter(p=>p.drillMm !== null)) {
      const position = padWorldPositionForPad(board,candidate,footprint,pad);
      if (!position) continue;
      const nearest = nearestBoardHole(board,position[0],position[2]);
      if (!nearest) {
        warnings.push(`Pad ${pad.number || '(unmarked)'} lies outside drilled board holes`);
        continue;
      }
      const [px,,pz] = holePosition(board,nearest);
      if (Math.hypot(px-position[0],pz-position[2])>PAD_SNAP_TOLERANCE_MM) {
        warnings.push(`Pad ${pad.number || '(unmarked)'} does not align to a hole`);
      } else {
        if (assigned.has(key(nearest)))
          warnings.push(`Two pads occupy board hole C${nearest.column+1} R${nearest.row+1}`);
        assigned.add(key(nearest));
      }
      if (Math.max(...pad.drillMm!) > board.holeRadiusMm*2+0.1)
        warnings.push(`Pad ${pad.number || '(unmarked)'} drill exceeds perfboard hole diameter`);
    }

    const candidateHoles = new Set(drilledHoles(board,candidate,footprint).map(key));
    for (const other of project.placements??[]) {
      if (other.componentId===candidate.componentId) continue;
      const otherFootprint = placementFootprint(project,other.componentId);
      const otherBounds = placementExtent(board,other,otherFootprint);
      const otherRef = project.kicad?.components.find(c=>c.id===other.componentId)?.reference ?? 'component';
      if (other.side===candidate.side && overlap(bounds,otherBounds,BODY_CLEARANCE_MM))
        warnings.push(`Possible body/courtyard overlap with ${otherRef}`);
      if (otherFootprint) {
        const shared = drilledHoles(board,other,otherFootprint)
          .some(h=>candidateHoles.has(key(h)));
        if (shared)
          warnings.push(`Drilled hole shared with ${otherRef} (${other.side} face)`);
      } else if (other.side!==candidate.side && overlap(bounds,otherBounds))
        warnings.push(`Cannot verify underside clearance against ${otherRef}`);
    }
    const footprintWires = project.wires.some(wire => {
      if (candidateHoles.has(key(wire.start.hole))) return true;
      if (wire.throughHoles?.some(j=>candidateHoles.has(key(j.hole)))) return true;
      return wire.points.some(p =>
        Math.abs(p[1]-(candidate.side==='top'?0:-board.thicknessMm)) < 2
        && pointInBoard(board,p[0],p[2])
        && p[0]>=bounds.left && p[0]<=bounds.right
        && p[2]>=bounds.top && p[2]<=bounds.bottom);
    });
    if (footprintWires)
      warnings.push('Existing wire or solder joint may intersect the component');
  }
  return { errors:[...new Set(errors)], warnings:[...new Set(warnings)], canPlace:errors.length===0 };
}
