import { type BoardDefinition, type ComponentPlacement, type PhysicalFootprint,
  type PhysicalPad, type ProjectDocument } from '../document';
import { padWorldPositionForPad } from '../physical-placement';
import { drilledHoleAtLocalXZ } from './board-frames';

export function footprintOf(project: ProjectDocument, componentId: string):
  PhysicalFootprint | undefined {
  const component = project.kicad?.components.find(item => item.id === componentId);
  return component ? project.kicad?.footprints?.[component.footprint] : undefined;
}

/** Only actual plated through-hole pad instances determine placement snap. */
export function throughHolePads(footprint?: PhysicalFootprint):
  { padIndex: number; pad: PhysicalPad }[] {
  return footprint?.pads.flatMap((pad, padIndex) =>
    pad.kind === 'thru_hole' && pad.drillMm
      ? [{ padIndex, pad }] : []) ?? [];
}

/** KiCad footprint X/Y transformed into component-local X/Z about its anchor. */
export function padOffsetXZ(footprint: PhysicalFootprint, pad: PhysicalPad,
  yawDeg: number): [number, number] {
  const anchor = footprint.pads.find(item => item.number === footprint.anchorPad)?.atMm ?? [0, 0];
  const dx = pad.atMm[0] - anchor[0], dz = pad.atMm[1] - anchor[1];
  const angle = yawDeg * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  return [dx * c + dz * s, -dx * s + dz * c];
}

export function hasDrilledPadOnBoard(board: BoardDefinition, placement: ComponentPlacement,
  footprint: PhysicalFootprint): boolean {
  return throughHolePads(footprint).some(({ pad }) => {
    const [x,,z] = padWorldPositionForPad(board, placement, footprint, pad);
    return drilledHoleAtLocalXZ(board, x, z) !== null;
  });
}
