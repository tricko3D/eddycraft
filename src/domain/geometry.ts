export type Vec3 = readonly [number, number, number];
export type Heading = readonly [number, number]; // X/Z
export type ExtrusionDirection = 'forward' | 'left' | 'right' | 'up' | 'down';

export const HORIZONTAL_STEP_MM = 2.54;
export const VERTICAL_STEP_MM = 0.5;
export const MIN_TOP_WIRE_Y_MM = 0.3;

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const subtract = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const scaled = (a: Vec3, factor: number): Vec3 => [a[0] * factor, a[1] * factor, a[2] * factor];

export function axisFor(direction: ExtrusionDirection, heading: Heading): Vec3 {
  const [x, z] = heading;
  switch (direction) {
    case 'forward': return [x, 0, z];
    case 'left': return [z === 0 ? 0 : -z, 0, x];
    case 'right': return [z, 0, x === 0 ? 0 : -x];
    case 'up': return [0, 1, 0];
    case 'down': return [0, -1, 0];
  }
}

export function nextHeading(direction: ExtrusionDirection, heading: Heading): Heading {
  const axis = axisFor(direction, heading);
  return direction === 'up' || direction === 'down' ? heading : [axis[0], axis[2]];
}

export function stepSize(direction: ExtrusionDirection, pitchMm: number): number {
  return direction === 'up' || direction === 'down' ? VERTICAL_STEP_MM : pitchMm;
}

export function extendPoint(
  point: Vec3,
  heading: Heading,
  direction: ExtrusionDirection,
  steps: number,
  pitchMm = HORIZONTAL_STEP_MM,
): Vec3 | null {
  if (!Number.isInteger(steps) || steps < 1 || !Number.isFinite(pitchMm) || pitchMm <= 0) {
    return null;
  }
  const end = add(point, scaled(axisFor(direction, heading), steps * stepSize(direction, pitchMm)));
  // A through-board transition needs an explicit, physically valid hole operation.
  if (end[1] < MIN_TOP_WIRE_Y_MM - 1e-9) return null;
  return end;
}

export function projectRayToAxis(
  rayOrigin: Vec3,
  rayDirection: Vec3,
  axisOrigin: Vec3,
  axis: Vec3,
): number {
  const w = subtract(axisOrigin, rayOrigin);
  const a = dot(axis, axis);
  const b = dot(axis, rayDirection);
  const c = dot(rayDirection, rayDirection);
  const d = dot(axis, w);
  const e = dot(rayDirection, w);
  const denominator = a * c - b * b;
  if (Math.abs(denominator) < 1e-7) return 0;
  return (b * e - c * d) / denominator;
}

export function samePoint(a: Vec3, b: Vec3, epsilon = 1e-6): boolean {
  return Math.abs(a[0] - b[0]) < epsilon
    && Math.abs(a[1] - b[1]) < epsilon
    && Math.abs(a[2] - b[2]) < epsilon;
}
