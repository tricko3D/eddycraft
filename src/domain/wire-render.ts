import type { Vec3 } from './geometry';

/** Display-only wire pieces; the persisted conductor still has one canonical polyline. */
export interface WireRenderPiece {
  from: Vec3;
  to: Vec3;
  nearHandle: boolean;
}

const pointAt = (from: Vec3, direction: Vec3, fraction: number): Vec3 => [
  from[0] + direction[0] * fraction,
  from[1] + direction[1] * fraction,
  from[2] + direction[2] * fraction,
];

/**
 * Split a 3D cylinder where it enters/leaves the spherical handle interaction
 * region. The renderer can locally tint/fade material there, rather than making
 * the entire wire transparent or rendering the gizmo through opaque insulation.
 * No geometry or electrical connection in the document is changed.
 */
export function splitWireNearHandle(
  from: Vec3,
  to: Vec3,
  focus: Vec3,
  radius: number,
): WireRenderPiece[] {
  if (!Number.isFinite(radius) || radius <= 0) return [{ from, to, nearHandle: false }];
  const d: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const o: Vec3 = [from[0] - focus[0], from[1] - focus[1], from[2] - focus[2]];
  const a = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  if (a < 1e-12) return [];
  const b = 2 * (d[0] * o[0] + d[1] * o[1] + d[2] * o[2]);
  const c = o[0] * o[0] + o[1] * o[1] + o[2] * o[2] - radius * radius;
  const discriminant = b * b - 4 * a * c;
  const cuts = [0, 1];
  if (discriminant > 0) {
    const root = Math.sqrt(discriminant);
    for (const t of [(-b - root) / (2 * a), (-b + root) / (2 * a)]) {
      if (t > 1e-6 && t < 1 - 1e-6) cuts.push(t);
    }
  }
  cuts.sort((x, y) => x - y);
  const pieces: WireRenderPiece[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const start = pointAt(from, d, cuts[i]);
    const end = pointAt(from, d, cuts[i + 1]);
    const mid = pointAt(from, d, (cuts[i] + cuts[i + 1]) / 2);
    const distanceSq = (mid[0] - focus[0]) ** 2
      + (mid[1] - focus[1]) ** 2
      + (mid[2] - focus[2]) ** 2;
    pieces.push({ from: start, to: end, nearHandle: distanceSq < radius * radius });
  }
  return pieces;
}
