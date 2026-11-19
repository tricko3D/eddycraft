import {
  assemblyBoards, holePosition, type BoardDefinition, type BoardHole, type BoardInstance,
  type ComponentPlacement, type PhysicalFootprint, type ProjectDocument, type WirePath,
} from './document';
import { componentFrame, padWorldPositionForPad } from './physical-placement';
import {worldToBoardXZ} from './geometry/board-frames';
import { hasDrilledPadOnBoard } from './geometry/pad-contacts';
import { componentLeadAttachments, MAX_LEAD_BEND_MM,
  STRAIGHT_LEAD_TOLERANCE_MM } from './component-leads';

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
  boardId?:string;
}

/** Camera under the substrate mounts on B.Cu, never inside or above the board. */
export function boardFaceFromCameraY(board:BoardDefinition,cameraY:number):'top'|'bottom' {
  return cameraY < -board.thicknessMm/2 ? 'bottom' : 'top';
}

/** A part can be intentionally staged in the workspace without being
 * inserted into the substrate. This is distinct from an unplaced part. */
export function isStagedOffBoard(
  board:BoardDefinition,placement:ComponentPlacement,
  footprint?:PhysicalFootprint,
):boolean {
  if (footprint && hasDrilledPadOnBoard(board,placement,footprint)) return false;
  const [x,,z]=componentFrame(board,placement).position;
  const halfW=(board.columns+1)*board.pitchMm/2;
  const halfD=(board.rows+1)*board.pitchMm/2;
  return Math.abs(x)>halfW || Math.abs(z)>halfD;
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

/** On the substrate, the anchor ALWAYS snaps to the nearest drilled hole.
 * Outside its physical outline the anchor is free, with no magnetic pull back
 * toward the last column or row. This applies to browser drag and gizmo move. */
export function snapComponent(
  board: BoardDefinition, componentId: string, x: number, z: number,
  side: ComponentPlacement['side'], rotationQuarterTurns: 0 | 1 | 2 | 3,
): ComponentPlacement | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const halfW=(board.columns+1)*board.pitchMm/2;
  const halfD=(board.rows+1)*board.pitchMm/2;
  if (Math.abs(x)<=halfW && Math.abs(z)<=halfD) {
    const hole={
      column:Math.max(0,Math.min(board.columns-1,
        Math.round(x/board.pitchMm+(board.columns-1)/2))),
      row:Math.max(0,Math.min(board.rows-1,
        Math.round(z/board.pitchMm+(board.rows-1)/2))),
    };
    return {componentId,anchorHole:hole,side,rotationQuarterTurns};
  }
  // A legacy hole address is kept for compatibility but the exact position
  // is authoritative for off-board staged components.
  const column = Math.round(x/board.pitchMm+(board.columns-1)/2);
  const row = Math.round(z/board.pitchMm+(board.rows-1)/2);
  return {
    componentId,side,rotationQuarterTurns,
    anchorHole:{
      column:Math.max(0,Math.min(board.columns-1,column)),
      row:Math.max(0,Math.min(board.rows-1,row)),
    },
    freePositionMm:[x,z],
  };
}

export function placementFootprint(
  project: ProjectDocument, componentId: string,
): PhysicalFootprint | undefined {
  const c = project.kicad?.components.find(component => component.id === componentId);
  return c ? project.kicad?.footprints?.[c.footprint] : undefined;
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

/** Pad-plane solder bridges and deliberately shared drilled contacts do not
 * intersect the component body. Only conductor geometry extending away from
 * the substrate on the component's own face can plausibly collide. */
function wireMayIntersectBody(
  wire:WirePath,owner:BoardInstance,placement:ComponentPlacement,
  bounds:Extent,padHoles:ReadonlySet<string>,
):boolean {
  if(wire.solderBridgeStart)return false;
  const board=owner.definition,surface=placement.side==='top'?0:-board.thicknessMm;
  const threshold=wire.diameterMm/2+0.12;
  const onBodySide=(y:number)=>placement.side==='top'
    ?y>surface+threshold:y<surface-threshold;
  const intentionalContacts=[wire.start,
    ...(wire.end.kind==='connected'?[wire.end.anchor]:[])].filter(anchor=>
      anchor.boardId===owner.id&&padHoles.has(key(anchor.hole)));
  for(let i=1;i<wire.points.length;i++){
    const from=wire.points[i-1],to=wire.points[i];
    if(!onBodySide(from[1])&&!onBodySide(to[1]))continue;
    const [ax,az]=worldToBoardXZ(owner,from[0],from[2]);
    const [bx,bz]=worldToBoardXZ(owner,to[0],to[2]);
    // Explicit vertical pin-hole entries are designed contacts; do not
    // exempt horizontal conductors routed through the body envelope.
    if(Math.hypot(ax-bx,az-bz)<0.1&&intentionalContacts.some(anchor=>{
      const [hx,,hz]=holePosition(board,anchor.hole);
      return Math.hypot(ax-hx,az-hz)<0.12;
    }))continue;
    const radius=wire.diameterMm/2;
    if(Math.max(ax,bx)+radius<bounds.left||
      Math.min(ax,bx)-radius>bounds.right||
      Math.max(az,bz)+radius<bounds.top||
      Math.min(az,bz)-radius>bounds.bottom)continue;
    return true;
  }
  return false;
}

/** Component leads can be bent slightly toward a nearby hole; the same
 * assignment drives both the rendered solder and physical collision warnings.
 * Non-plated mounting holes and staged off-board parts are excluded. */
export function drilledHoles(
  board: BoardDefinition, placement: ComponentPlacement,
  footprint: PhysicalFootprint,
): BoardHole[] {
  return componentLeadAttachments(board,placement,footprint)
    .map(attachment=>attachment.hole);
}

export function validatePlacement(
  project: ProjectDocument, candidate: ComponentPlacement,
): PlacementValidation {
  const boards=assemblyBoards(project);
  const owner=boards.find(item=>item.id===(candidate.boardId??boards[0]?.id));
  const board=owner?.definition??project.board;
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
    (candidate.rotationDeg !== undefined && !Number.isFinite(candidate.rotationDeg)) ||
    (candidate.side !== 'top' && candidate.side !== 'bottom')) {
    return { errors: ['Unsupported orientation'], warnings: [], canPlace: false };
  }

  if (candidate.freePositionMm &&
    (!Number.isFinite(candidate.freePositionMm[0]) ||
      !Number.isFinite(candidate.freePositionMm[1])))
    return {errors:['Invalid placement coordinates'],warnings:[],canPlace:false};

  const staging=isStagedOffBoard(board,candidate,placementFootprint(project,candidate.componentId));
  const halfW=(board.columns+1)*board.pitchMm/2;
  const halfD=(board.rows+1)*board.pitchMm/2;
  const footprint = placementFootprint(project,candidate.componentId);
  if (!footprint) {
    warnings.push('Footprint geometry unavailable; pad alignment cannot be verified');
  } else {
    const bounds = placementExtent(board,candidate,footprint);
    if (bounds.left < -halfW || bounds.right > halfW
        || bounds.top < -halfD || bounds.bottom > halfD)
      if (!staging) warnings.push('Component outline extends beyond board edges');

    const assigned = new Set<string>();
    const leadAttachments=componentLeadAttachments(board,candidate,footprint);
    const leadByPad=new Map(leadAttachments.map(a=>[a.padIndex,a]));
    if (staging) {
      // Loose parts on the work area are not inserted into the board: no
      // drill alignment or occupancy checks until they approach it.
      return {errors:[],warnings:[],canPlace:true};
    }
    for (let i=0;i<footprint.pads.length;i++) {
      const pad=footprint.pads[i];
      if (!pad.drillMm || pad.kind==='np_thru_hole') continue;
      const position=padWorldPositionForPad(board,candidate,footprint,pad);
      const nearest=nearestBoardHole(board,position[0],position[2]);
      const label=pad.number || '(unmarked)';
      const attachment=leadByPad.get(i);
      if (!nearest) {
        warnings.push(`Pad ${label} lies outside drilled board holes`);
      } else if (!attachment) {
        warnings.push(`Pad ${label} does not align to a hole (lead bend exceeds ${MAX_LEAD_BEND_MM} mm along a board axis or drill is too large)`);
      } else {
        if (attachment.offsetMm>STRAIGHT_LEAD_TOLERANCE_MM)
          warnings.push(`Pad ${label} needs a ${attachment.offsetMm.toFixed(2)} mm bent lead to reach its hole`);
        if (assigned.has(key(attachment.hole)))
          warnings.push(`Two pads occupy board hole C${attachment.hole.column+1} R${attachment.hole.row+1}`);
        assigned.add(key(attachment.hole));
      }
      if (Math.max(...pad.drillMm) > board.holeRadiusMm*2+0.1)
        warnings.push(`Pad ${label} drill exceeds perfboard hole diameter`);
    }

    const candidateHoles = new Set(drilledHoles(board,candidate,footprint).map(key));
    for (const other of project.placements??[]) {
      if (other.componentId===candidate.componentId||
        (other.boardId??boards[0]?.id)!==(candidate.boardId??boards[0]?.id))continue;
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
    // Compare actual elevated segments in board-local coordinates, not
    // shared pad identities or flat solder-bridge geometry.
    if(owner&&project.wires.some(wire=>
      wireMayIntersectBody(wire,owner,candidate,bounds,candidateHoles)))
      warnings.push('Existing raised wire may intersect the component body');
  }
  return { errors:[...new Set(errors)], warnings:[...new Set(warnings)], canPlace:errors.length===0 };
}

