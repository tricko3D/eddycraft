import { holePosition, type BoardDefinition, type ComponentPlacement, type PhysicalFootprint, type PhysicalPad } from './document';

/** World-space position of a footprint-local point. The anchor pad, not the
 * model's bounds, always coincides with the selected perfboard hole.
 * KiCad local X/Y maps to ProtoCad world X/Z; Y is the board normal. */
export function componentFrame(
  board: BoardDefinition, placement: ComponentPlacement, footprint?: PhysicalFootprint,
) {
  const [x, z] = placement.freePositionMm ??
    (([hx, , hz]) => [hx, hz] as [number, number])(holePosition(board, placement.anchorHole));
  const pad = footprint?.pads.find(p => p.number === footprint.anchorPad);
  const anchor: [number, number] = pad ? [...pad.atMm] : [0, 0];
  return {
    position: [x, placement.side === 'bottom' ? -board.thicknessMm : 0, z] as [number,number,number],
    rotationY: (placement.rotationDeg ?? placement.rotationQuarterTurns * 90) * Math.PI / 180,
    normal: placement.side === 'bottom' ? -1 : 1,
    anchor,
  };
}

/** Used by snapping, later clearance checks and manual verification. */
export function padWorldPositionForPad(
  board: BoardDefinition, placement: ComponentPlacement,
  footprint: PhysicalFootprint, pad: PhysicalPad,
): [number, number, number] {
  const frame = componentFrame(board, placement, footprint);
  const [dx, dz] = [pad.atMm[0] - frame.anchor[0], pad.atMm[1] - frame.anchor[1]];
  const c = Math.cos(frame.rotationY);
  const s = Math.sin(frame.rotationY);
  return [
    frame.position[0] + dx * c + dz * s,
    frame.position[1],
    frame.position[2] - dx * s + dz * c,
  ];
}

/** Pin-number lookup is convenient for net connectivity, but physical
 * validation must use the actual pad instance (NPTH holes often share ""). */
export function padWorldPosition(
  board: BoardDefinition, placement: ComponentPlacement,
  footprint: PhysicalFootprint, padNumber: string,
): [number, number, number] | null {
  const pad = footprint.pads.find(p => p.number===padNumber);
  return pad ? padWorldPositionForPad(board,placement,footprint,pad) : null;
}
