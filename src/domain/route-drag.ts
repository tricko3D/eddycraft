import type { BoardDefinition, BoardHole, ThroughHoleJoint, WirePath } from './document';
import {
  add, dot, minimumWireCenterHeight, samePoint, scaled, subtract,
  type Vec3,
} from './geometry';
import { wireDiameter } from './wire-route';

const EPS = 1e-6;
const round = (n: number) => Number(n.toFixed(6));
const cleanPoint = (point: Vec3): Vec3 => [round(point[0]), round(point[1]), round(point[2])];
const norm = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);
const sameLine = (a: Vec3, b: Vec3) =>
  norm(a) > EPS && Math.abs(dot(a, b) / (norm(a) * norm(b))) > 1 - 1e-6;

function nearestHole(board: BoardDefinition, x: number, z: number): BoardHole | null {
  const column = Math.round(x / board.pitchMm + (board.columns - 1) / 2);
  const row = Math.round(z / board.pitchMm + (board.rows - 1) / 2);
  if (column < 0 || column >= board.columns || row < 0 || row >= board.rows) return null;
  const hx = (column - (board.columns - 1) / 2) * board.pitchMm;
  const hz = (row - (board.rows - 1) / 2) * board.pitchMm;
  return Math.hypot(x - hx, z - hz) <= 1e-4 ? { column, row } : null;
}

function routeIsPhysical(points: readonly Vec3[], board: BoardDefinition, diameterMm: number): boolean {
  if (diameterMm > board.holeRadiusMm * 2 - 0.04) {
    // Such a wire can be laid across the board but cannot fit through its holes.
    if (points.some(point => point[1] < -EPS)) return false;
  }
  const topLimit = minimumWireCenterHeight(diameterMm);
  const bottomLimit = -board.thicknessMm - topLimit;
  for (let i = 1; i < points.length; i++) {
    const start = points[i - 1];
    const end = points[i];
    if (samePoint(start, end)) return false;
    const minY = Math.min(start[1], end[1]);
    const maxY = Math.max(start[1], end[1]);
    if (minY >= topLimit - EPS || maxY <= bottomLimit + EPS) continue;

    // Inside the substrate (or too close to either face), only a vertical
    // conductor centred inside an existing drilled hole may pass.
    if (Math.hypot(start[0] - end[0], start[2] - end[2]) > 1e-4) return false;
    if (!nearestHole(board, start[0], start[2])) return false;
    if (diameterMm > board.holeRadiusMm * 2 - 0.04) return false;
  }
  return true;
}

function detectSolderedThroughHoles(
  wire: WirePath, points: readonly Vec3[], board: BoardDefinition,
): ThroughHoleJoint[] {
  const joints: ThroughHoleJoint[] = [];
  const bottomClearance = -board.thicknessMm - minimumWireCenterHeight(wireDiameter(wire));

  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1];
    const to = points[i];
    if (Math.hypot(from[0] - to[0], from[2] - to[2]) > 1e-4) continue;
    if (Math.max(from[1], to[1]) < -EPS || Math.min(from[1], to[1]) > bottomClearance + EPS) continue;
    const hole = nearestHole(board, from[0], from[2]);
    if (!hole) continue;
    const id = `${wire.id}:through:${hole.column}:${hole.row}:bottom`;
    if (!joints.some(joint => joint.id === id)) {
      joints.push({ id, kind: 'solderedThroughHole', hole, side: 'bottom' });
    }
  }
  return joints;
}

/**
 * Rebuild a complete wire from the original drag-start snapshot, using the
 * displacement along a world/board axis. Every pointer move calls this function
 * with the same original route, so crossing a bend or the board does not require
 * releasing and grabbing a handle again.
 *
 * When moving opposite the last segment, material is consumed first. Excess
 * distance continues in the requested direction, potentially through a valid
 * perfboard hole. The caller commits the final snapshot as ONE undo transaction.
 */
export function dragWireRoute(
  wire: WirePath,
  axis: Vec3,
  signedSteps: number,
  board: BoardDefinition,
): WirePath | null {
  if (!Number.isInteger(signedSteps) || signedSteps === 0 || Math.abs(signedSteps) > 10000) return null;
  if (wire.points.length < 2) return null;

  const magnitude = norm(axis);
  if (!Number.isFinite(magnitude) || magnitude < EPS) return null;
  const unit = scaled(axis, 1 / magnitude);
  const direction = signedSteps < 0 ? scaled(unit, -1) : unit;
  const step = Math.abs(unit[1]) > 0.5 ? wireDiameter(wire) : board.pitchMm;
  let remaining = Math.abs(signedSteps) * step;
  const points: Vec3[] = wire.points.map(point => [...point] as Vec3);
  let retracted = false;

  // Retraction is allowed in either drag direction, but an inward motion on a
  // positive-pointing handle never spawns backwards geometry automatically.
  while (remaining > EPS && points.length > 1) {
    const end = points[points.length - 1];
    const previous = points[points.length - 2];
    const segment = subtract(end, previous);
    const segmentLength = norm(segment);
    if (!sameLine(segment, direction) || dot(segment, direction) >= -EPS) break;

    retracted = true;
    if (remaining >= segmentLength - EPS) {
      points.pop();
      remaining -= segmentLength;
    } else {
      points[points.length - 1] = cleanPoint(add(end, scaled(direction, remaining)));
      remaining = 0;
    }
  }

  if (signedSteps < 0 && !retracted) return null;

  if (remaining > EPS) {
    // Negative drags must de-extrude, not accidentally create a U-turn.
    // Exception: a vertical drag that has already consumed its former leg
    // can continue past an actual horizontal bend, producing the new vertical
    // leg in the SAME gesture. At the starting anchor, never reverse.
    const continueAfterBend = signedSteps >= 0 ||
      (retracted && Math.abs(direction[1]) > 0.5 && points.length > 1);
    if (continueAfterBend) {
      const end = points[points.length - 1];
      const target = cleanPoint(add(end, scaled(direction, remaining)));
      if (points.length === 1) points.push(target);
      else {
        const lastSegment = subtract(end, points[points.length - 2]);
        if (sameLine(lastSegment, direction) && dot(lastSegment, direction) > EPS) {
          points[points.length - 1] = target;
        } else {
          points.push(target);
        }
      }
    }
  }

  if (points.length < 2) {
    // A complete retract to the fixed start leaves a tiny, editable lead in
    // the existing direction instead of deleting the electrical anchor.
    return null;
  }
  if (!routeIsPhysical(points, board, wireDiameter(wire))) return null;
  if (points.length === wire.points.length &&
    points.every((point, i) => samePoint(point, wire.points[i]))) return null;

  // Retain the most recent board-plane heading through vertical routing. It is
  // needed to orient the horizontal left/right handles at the wire endpoint.
  let heading = wire.heading;
  for (let i = points.length - 1; i >= 1; i--) {
    const dx = points[i][0] - points[i - 1][0];
    const dz = points[i][2] - points[i - 1][2];
    const length = Math.hypot(dx, dz);
    if (length > EPS) {
      heading = [round(dx / length), round(dz / length)];
      break;
    }
  }

  const result: WirePath = { ...wire, points, heading };
  result.throughHoles = detectSolderedThroughHoles(result, points, board);
  return result;
}

/** Does a proposed route physically pass through a drilled board hole? */
export function routeThroughHoles(wire: WirePath, board: BoardDefinition): ThroughHoleJoint[] {
  return detectSolderedThroughHoles(wire, wire.points, board);
}
