import type { WirePath } from './document';
import type { Vec3 } from './geometry';

export interface WirePreviewPiece {
  from: Vec3;
  to: Vec3;
  /** Only uncommitted conductor material receives diagonal construction hatching. */
  construction: boolean;
}

const EPSILON = 1e-5;
function dot(a: Vec3, b: Vec3) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function interpolate(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t];
}
function parameterOnSegment(point: Vec3, from: Vec3, to: Vec3): number | null {
  const delta = sub(to, from);
  const lengthSq = dot(delta, delta);
  if (lengthSq <= EPSILON ** 2) return null;
  const t = dot(sub(point, from), delta) / lengthSq;
  if (t < -EPSILON || t > 1 + EPSILON) return null;
  const projected = interpolate(from, to, t);
  const off = sub(projected, point);
  return dot(off, off) <= EPSILON ** 2 ? Math.max(0, Math.min(1, t)) : null;
}

/**
 * Pure visual diff between a committed polyline and a pointer-move candidate.
 * The candidate is the only geometry rendered, so retracted material disappears.
 * Unchanged or shortened segments stay fully opaque; newly extruded lengths are
 * subdivided and marked for black diagonal construction stripes.
 *
 * This never changes or serializes the authoritative wire geometry.
 */
export function previewWirePieces(committed: WirePath, candidate: WirePath): WirePreviewPiece[] {
  const oldSegments = committed.points.slice(1).map((to, index) => ({
    from: committed.points[index], to,
  }));
  const pieces: WirePreviewPiece[] = [];

  for (let i = 1; i < candidate.points.length; i++) {
    const from = candidate.points[i - 1];
    const to = candidate.points[i];
    const cuts = [0, 1];

    for (const existing of oldSegments) {
      // An old endpoint inside a new longer segment separates unchanged
      // construction from additional conductor, even on collinear extensions.
      for (const oldEnd of [existing.from, existing.to]) {
        const t = parameterOnSegment(oldEnd, from, to);
        if (t !== null && t > EPSILON && t < 1 - EPSILON) cuts.push(t);
      }
    }
    cuts.sort((a, b) => a - b);
    for (let j = 1; j < cuts.length; j++) {
      const start = cuts[j - 1];
      const finish = cuts[j];
      if (finish - start <= EPSILON) continue;
      const midpoint = interpolate(from, to, (start + finish) / 2);
      const existing = oldSegments.some(segment =>
        parameterOnSegment(midpoint, segment.from, segment.to) !== null);
      pieces.push({
        from: interpolate(from, to, start),
        to: interpolate(from, to, finish),
        construction: !existing,
      });
    }
  }
  return pieces;
}
