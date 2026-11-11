import {
  holePosition, type BoardDefinition, type BoardHole,
  type ComponentPlacement, type PhysicalFootprint,
} from './document';
import { padWorldPositionForPad } from './physical-placement';
import { drilledHoleAtLocalXZ } from './geometry/board-frames';

/** A small bend in a compliant through-hole lead is physically plausible.
 * The limit applies independently along each board axis and stays below
 * half a pitch. A short diagonal bend may have a larger Euclidean length
 * while still reaching one unambiguous nearest hole. */
export const MAX_LEAD_BEND_MM = 1.15;
export const STRAIGHT_LEAD_TOLERANCE_MM = 0.20;

export interface ComponentLeadAttachment {
  padIndex: number;
  padNumber: string;
  hole: BoardHole;
  padWorld: [number, number, number];
  holeWorld: [number, number, number];
  offsetMm: number;
  bent: boolean;
  /** Approximate visualization diameter, not an inferred manufacturer's pin spec. */
  leadRadiusMm: number;
}

/** Visual/physical hole assignment for numbered through-hole leads.
 * An off-board component is staged, not soldered. Non-plated holes and SMD
 * pads never become electrical joints. Each pad instance stays distinct,
 * even when two pads map to the same hole (validation flags that conflict).
 *
 * No net topology is inferred. These are mechanical/visual joints only. */
export function componentLeadAttachments(
  board: BoardDefinition,
  placement: ComponentPlacement,
  footprint: PhysicalFootprint,
): ComponentLeadAttachment[] {
  const attachments:ComponentLeadAttachment[]=[];
  const maximumBend=Math.min(MAX_LEAD_BEND_MM,Math.max(0,board.pitchMm/2-0.1));
  for (let index=0;index<footprint.pads.length;index++) {
    const pad=footprint.pads[index];
    // A plated through-hole pin is required. NPTH mounting holes and SMD pads
    // should never be automatically presented as soldered connections.
    if (pad.kind!=='thru_hole' || !pad.drillMm) continue;
    const padWorld=padWorldPositionForPad(board,placement,footprint,pad);
    const nearest=drilledHoleAtLocalXZ(board,padWorld[0],padWorld[2]);
    if (!nearest) continue;
    const holeWorld=holePosition(board,nearest);
    const offsetMm=Math.hypot(
      padWorld[0]-holeWorld[0],padWorld[2]-holeWorld[2]);
    if (Math.abs(padWorld[0]-holeWorld[0])>maximumBend+1e-6 ||
      Math.abs(padWorld[2]-holeWorld[2])>maximumBend+1e-6) continue;

    // A footprint drill larger than the real perfboard opening cannot be
    // declared to fit just by drawing a piece of silver metal.
    const drillDiameter=Math.max(...pad.drillMm);
    if (drillDiameter>board.holeRadiusMm*2+0.1) continue;
    const leadRadiusMm=Math.min(
      0.34, board.holeRadiusMm*0.78,
      Math.max(0.14,Math.min(...pad.drillMm)/2-0.10),
    );
    attachments.push({
      padIndex:index,padNumber:pad.number,hole:nearest,
      padWorld,holeWorld:[...holeWorld],offsetMm,
      bent:offsetMm>STRAIGHT_LEAD_TOLERANCE_MM,
      leadRadiusMm,
    });
  }
  return attachments;
}

