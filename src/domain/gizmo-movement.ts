/** Shared placement-gizmo math, independent from Three.js and React. */
export function normalizedQuarterTurn(turn: number): 0 | 1 | 2 | 3 {
  return ((turn % 4 + 4) % 4) as 0 | 1 | 2 | 3;
}

/** Convert mouse motion projected along a world-space X/Z handle into whole
 * board-hole steps. A nearly edge-on axis is not stable enough to edit. */
export function projectedAxisSteps(
  movement: readonly [number, number],
  screenPitch: readonly [number, number],
): number | null {
  const [dx, dy] = movement;
  const [sx, sy] = screenPitch;
  const magnitude = sx * sx + sy * sy;
  if (!Number.isFinite(magnitude) || magnitude < 4
      || !Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  return Math.max(-10000, Math.min(10000,
    Math.round((dx * sx + dy * sy) / magnitude)));
}

/** Free movement along the selected world axis, measured in millimetres.
 * A magnetic hole snap is a separate decision, so this function never forces
 * a staged component onto the board. */
export function projectedAxisOffsetMm(
  movement:readonly [number,number],
  screenPitch:readonly [number,number],
  pitchMm:number,
):number|null {
  const [dx,dy]=movement,[sx,sy]=screenPitch;
  const denom=sx*sx+sy*sy;
  if (denom<4 || !Number.isFinite(denom) || !Number.isFinite(dx)
    || !Number.isFinite(dy) || !Number.isFinite(pitchMm) || pitchMm<=0)
    return null;
  return (dx*sx+dy*sy)/denom*pitchMm;
}
