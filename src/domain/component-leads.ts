import {
  holePosition, type BoardDefinition, type BoardHole,
  type ComponentPlacement, type PhysicalFootprint,
} from './document';
import { componentFrame, padWorldPositionForPad } from './physical-placement';

/** A small bend in a compliant through-hole lead is physically plausible.
 * This is deliberately below half a perfboard pitch, so an attachment cannot
 * bridge over to a neighbouring column or silently invent a long lead. */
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

function closestHole(board: BoardDefinition, x: number, z: number): BoardHole | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const column=Math.round(x/board.pitchMm+(board.columns-1)/2);
  const row=Math.round(z/board.pitchMm+(board.rows-1)/2);
  return column>=0 && row>=0 && column<board.columns && row<board.rows
    ? {column,row} : null;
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
  const frame=componentFrame(board,placement,footprint);
  const halfW=(board.columns+1)*board.pitchMm/2;
  const halfD=(board.rows+1)*board.pitchMm/2;
  if (Math.abs(frame.position[0])>halfW || Math.abs(frame.position[2])>halfD)
    return [];

  const attachments:ComponentLeadAttachment[]=[];
  const maximumBend=Math.min(MAX_LEAD_BEND_MM,Math.max(0,board.pitchMm/2-0.1));
  for (let index=0;index<footprint.pads.length;index++) {
    const pad=footprint.pads[index];
    // A plated through-hole pin is required. NPTH mounting holes and SMD pads
    // should never be automatically presented as soldered connections.
    if (pad.kind!=='thru_hole' || !pad.drillMm) continue;
    const padWorld=padWorldPositionForPad(board,placement,footprint,pad);
    const nearest=closestHole(board,padWorld[0],padWorld[2]);
    if (!nearest) continue;
    const holeWorld=holePosition(board,nearest);
    const offsetMm=Math.hypot(
      padWorld[0]-holeWorld[0],padWorld[2]-holeWorld[2]);
    if (offsetMm>maximumBend+1e-6) continue;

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
