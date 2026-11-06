import type { WirePath } from './document';
import {
  add, axisFor, DEFAULT_WIRE_DIAMETER_MM, dot, extendPoint,
  minimumWireCenterHeight, nextHeading, samePoint, scaled, stepSize, subtract,
  type ExtrusionDirection, type Heading, type Vec3,
} from './geometry';

/**
 * The ordered polyline is the authoritative route. Its vertices are editable
 * physical bends; Three.js meshes are derived from consecutive vertex pairs.
 *
 * Future segment dragging can translate the pair at (index, index + 1), then
 * recompute their adjoining segments and keep bends connected, without any
 * change to the stored route format or the renderer's identity.
 */
export interface RouteSegment {
  wireId: string;
  index: number;
  from: Vec3;
  to: Vec3;
}

export function routeSegments(wire: WirePath): RouteSegment[] {
  return wire.points.slice(1).map((to, index) => ({
    wireId: wire.id, index, from: wire.points[index], to,
  }));
}

export function wireDiameter(wire: WirePath): number {
  return wire.diameterMm ?? DEFAULT_WIRE_DIAMETER_MM;
}

function horizontalHeading(points: readonly Vec3[]): Heading {
  for (let i = points.length - 1; i > 0; i -= 1) {
    const dx = points[i][0] - points[i - 1][0];
    const dz = points[i][2] - points[i - 1][2];
    const length = Math.hypot(dx, dz);
    if (length > 1e-5) return [dx / length, dz / length];
  }
  return [1, 0];
}

function segmentParallelToAxis(segment: Vec3, axis: Vec3) {
  const length = Math.hypot(...segment);
  return length > 1e-7 && Math.abs(dot(segment, axis) / length) > 1 - 1e-6;
}

/**
 * One drag, one immutable route change, regardless of the number of mousemove
 * events. Positive drag extends/turns, except when the selected arrow points
 * exactly opposite the latest segment, in which case it retracts that segment.
 *
 * Negative drag ONLY retracts an aligned existing segment. It can never
 * generate a reverse wire or change unrelated bends.
 */
export function adjustWireRoute(
  wire: WirePath,
  direction: ExtrusionDirection,
  signedSteps: number,
  pitchMm: number,
): WirePath | null {
  if (!Number.isInteger(signedSteps) || signedSteps === 0 || Math.abs(signedSteps) > 10000
    || !Number.isFinite(pitchMm) || pitchMm <= 0) return null;
  const points = wire.points;
  if (points.length < 2) return null;

  const diameter = wireDiameter(wire);
  const axis = axisFor(direction, wire.heading);
  const last = points[points.length - 1];
  const before = points[points.length - 2];
  const lastSegment = subtract(last, before);
  const aligned = segmentParallelToAxis(lastSegment, axis);
  const lastProjection = dot(lastSegment, axis);

  // Drag in reverse, or use an arrow pointing opposite the current segment:
  // collapse the existing segment without adding a U-turn.
  const retract = signedSteps < 0
    ? aligned && lastProjection > 1e-6
    : aligned && lastProjection < -1e-6;

  if (signedSteps < 0 && !retract) return null;
  if (retract) {
    const segmentLength = Math.hypot(...lastSegment);
    const advance = Math.abs(signedSteps) * stepSize(direction, pitchMm, diameter);
    const remaining = Math.max(0, segmentLength - advance);
    const directionBack = scaled(lastSegment, -1 / segmentLength);
    const newEnd = add(last, scaled(directionBack, segmentLength - remaining));

    // Keep at least the original board-hole lead and never embed insulation in
    // the substrate. Returning null leaves this wire untouched.
    if (points.length === 2 && newEnd[1] < minimumWireCenterHeight(diameter) - 1e-6) {
      return null;
    }

    if (remaining <= 1e-6 && points.length > 2) {
      const shortened = points.slice(0, -1);
      return { ...wire, points: shortened, heading: horizontalHeading(shortened) };
    }
    if (remaining <= 1e-6 || samePoint(last, newEnd)) return null;

    const rounded: Vec3 = [
      Number(newEnd[0].toFixed(6)), Number(newEnd[1].toFixed(6)),
      Number(newEnd[2].toFixed(6)),
    ];
    if (rounded[1] < minimumWireCenterHeight(diameter) - 1e-6) return null;
    const shortened = [...points.slice(0, -1), rounded];
    return { ...wire, points: shortened, heading: horizontalHeading(shortened) };
  }

  const end = extendPoint(last, wire.heading, direction, signedSteps, pitchMm, diameter);
  if (!end || samePoint(last, end)) return null;

  // Collinear extrusion changes the existing endpoint rather than inserting a
  // meaningless extra vertex. Actual turns create vertices (future bend handles).
  const updated = aligned && lastProjection > 1e-6
    ? [...points.slice(0, -1), end]
    : [...points, end];
  return {
    ...wire,
    points: updated,
    heading: nextHeading(direction, wire.heading),
  };
}
