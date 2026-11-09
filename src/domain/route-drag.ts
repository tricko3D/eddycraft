import {assemblyBoards, type BoardDefinition, type BoardHole, type BoardInstance,
  type ProjectDocument, type ThroughHoleJoint, type WirePath } from './document';
import {boardAtWorldXZ,boardHoleWorld,drilledHoleAtLocalXZ,worldToBoardXZ} from './geometry/board-frames';
import {boardPhysicalSize} from './board-assembly';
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
  return Math.hypot(x - hx, z - hz) <= 1e-4 ? {
    column:column===0?0:column,row:row===0?0:row,
  } : null;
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
 * A wire route is stored in assembly-world coordinates. Each board is tested
 * in its own local frame, so joined and quarter-turned substrates do not
 * inherit the primary board's drill grid.
 */
function intersectSubstrate(a: Vec3, b: Vec3, board: BoardInstance, clearance: number): boolean {
  const [ax, az] = worldToBoardXZ(board, a[0], a[2]);
  const [bx, bz] = worldToBoardXZ(board, b[0], b[2]);
  const [width, depth] = boardPhysicalSize(board.definition);
  let low = 0;
  let high = 1;
  const clip = (start: number, end: number, min: number, max: number) => {
    const delta = end - start;
    if (Math.abs(delta) < EPS) return start >= min - EPS && start <= max + EPS;
    const t0 = (min - start) / delta;
    const t1 = (max - start) / delta;
    low = Math.max(low, Math.min(t0, t1));
    high = Math.min(high, Math.max(t0, t1));
    return low <= high + EPS;
  };
  return clip(ax, bx, -width / 2, width / 2)
    && clip(az, bz, -depth / 2, depth / 2)
    && clip(a[1], b[1], -board.definition.thicknessMm - clearance, clearance);
}

function routeIsPhysicalAssembly(points: readonly Vec3[], project: ProjectDocument, diameter: number): boolean {
  const boards = assemblyBoards(project);
  const clearance = minimumWireCenterHeight(diameter);
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1];
    const to = points[i];
    if (samePoint(from, to)) return false;
    for (const board of boards) {
      if (!intersectSubstrate(from, to, board, clearance)) continue;
      if (Math.hypot(from[0] - to[0], from[2] - to[2]) > EPS) return false;
      const [x, z] = worldToBoardXZ(board, from[0], from[2]);
      if (!nearestHole(board.definition, x, z) ||
        diameter > board.definition.holeRadiusMm * 2 - 0.04) return false;
    }
  }
  return true;
}

function assemblyThroughHoles(wire: WirePath, points: readonly Vec3[], project: ProjectDocument):
  ThroughHoleJoint[] {
  const joints: ThroughHoleJoint[] = [];
  for (const board of assemblyBoards(project)) {
    const diameter = wireDiameter(wire);
    if (diameter > board.definition.holeRadiusMm * 2 - 0.04) continue;
    const bottom = -board.definition.thicknessMm - minimumWireCenterHeight(diameter);
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1];
      const to = points[i];
      if (Math.hypot(from[0] - to[0], from[2] - to[2]) > 1e-4) continue;
      if (Math.max(from[1], to[1]) < -EPS || Math.min(from[1], to[1]) > bottom + EPS) continue;
      const [x, z] = worldToBoardXZ(board, from[0], from[2]);
      const hole = nearestHole(board.definition, x, z);
      if (!hole) continue;
      const id = `${wire.id}:through:${board.id}:${hole.column}:${hole.row}:bottom`;
      if (!joints.some(joint => joint.id === id))
        joints.push({id, kind:'solderedThroughHole', boardId:board.id, hole, side:'bottom'});
    }
  }
  return joints;
}

/** When advancing across a physical join, the first hole on the destination
 * board is not generally a whole number of source-board pitches away. The
 * finger rail and edge clearance create a variable-length crossing step.
 * Snap only in the destination's drilled-cell footprint, and only along a
 * physical board-to-board join, never snap arbitrary free-space wire bends. */
function snapCrossBoardRoute(
  start:Vec3,endpoint:Vec3,direction:Vec3,wire:WirePath,project:ProjectDocument,
):Vec3 {
  if(Math.abs(direction[1])>0.5)return endpoint;
  const boards=assemblyBoards(project);
  // Entering a board's non-drilled finger margin does not mean the wire
  // has joined its hole grid. Retain the last true drilled owner until a
  // valid destination cell is reached, even across separate short drags.
  const lastDrilledOwner=[...wire.points].reverse().map(point=>{
    const board=boardAtWorldXZ(project,point[0],point[2]);
    if(!board)return undefined;
    const [x,z]=worldToBoardXZ(board,point[0],point[2]);
    const hole=drilledHoleAtLocalXZ(board.definition,x,z);
    if(!hole)return undefined;
    const [hx,,hz]=boardHoleWorld(board,hole);
    return Math.hypot(hx-point[0],hz-point[2])<1e-4?board:undefined;
  }).find(Boolean);
  const source=lastDrilledOwner ??
    boards.find(board=>board.id===(wire.start.boardId??boards[0].id))??boards[0];
  const dest=boardAtWorldXZ(project,endpoint[0],endpoint[2]);
  if(!dest||dest.id===source.id)return endpoint;
  if(dest.joinedTo?.boardId!==source.id && source.joinedTo?.boardId!==dest.id)
    return endpoint;
  const [lx,lz]=worldToBoardXZ(dest,endpoint[0],endpoint[2]);
  const hole=drilledHoleAtLocalXZ(dest.definition,lx,lz);
  if(!hole)return endpoint;
  const [wx,,wz]=boardHoleWorld(dest,hole);
  if(Math.hypot(wx-endpoint[0],wz-endpoint[2])>dest.definition.pitchMm*0.72)
    return endpoint;
  if((wx-start[0])*direction[0]+(wz-start[2])*direction[2]<EPS)return endpoint;
  return [round(wx),endpoint[1],round(wz)];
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
  board: BoardDefinition | ProjectDocument,
): WirePath | null {
  if (!Number.isInteger(signedSteps) || signedSteps === 0 || Math.abs(signedSteps) > 10000) return null;
  if (wire.points.length < 2) return null;

  const magnitude = norm(axis);
  if (!Number.isFinite(magnitude) || magnitude < EPS) return null;
  const unit = scaled(axis, 1 / magnitude);
  const direction = signedSteps < 0 ? scaled(unit, -1) : unit;
  const owner = 'schemaVersion' in board ?
    (boardAtWorldXZ(board, wire.points.at(-1)![0], wire.points.at(-1)![2]) ??
      assemblyBoards(board).find(item => item.id === wire.start.boardId) ?? assemblyBoards(board)[0]) : null;
  const step = Math.abs(unit[1]) > 0.5 ? wireDiameter(wire)+0.12 :
    (owner?.definition.pitchMm ?? ('schemaVersion' in board ? board.board.pitchMm : board.pitchMm));
  let remaining = Math.abs(signedSteps) * step;
  const points: Vec3[] = wire.points.map(point => [...point] as Vec3);

  // Consume any trailing collinear segment pointing opposite the drag.
  // This remains reversible because every preview is rebuilt from the same
  // immutable snapshot at pointer-down, including mid-drag sign changes.
  while (remaining > EPS && points.length > 1) {
    const end = points[points.length - 1];
    const previous = points[points.length - 2];
    const segment = subtract(end, previous);
    const segmentLength = norm(segment);
    if (!sameLine(segment, direction) || dot(segment, direction) >= -EPS) break;

    if (remaining >= segmentLength - EPS) {
      points.pop();
      remaining -= segmentLength;
    } else {
      points[points.length - 1] = cleanPoint(add(end, scaled(direction, remaining)));
      remaining = 0;
    }
  }

  if (remaining > EPS) {
    // All four arrows are bidirectional. Their orientation is a visual affordance,
    // not a restriction: dragging in either direction uses the same constrained
    // axis. Retraction consumes the opposing tail first; any remaining distance
    // continues as a new leg, even across a bend in the same mouse gesture.
    const end = points[points.length - 1];
    const raw=cleanPoint(add(end,scaled(direction,remaining)));
    const target='schemaVersion' in board
      ? snapCrossBoardRoute(end,raw,direction,wire,board):raw;
    if (points.length === 1) {
      points.push(target);
    } else {
      const lastSegment = subtract(end, points[points.length - 2]);
      if (sameLine(lastSegment, direction) && dot(lastSegment, direction) > EPS) {
        points[points.length - 1] = target;
      } else {
        points.push(target);
      }
    }
  }

  if (points.length < 2) return null;
  const valid = 'schemaVersion' in board
    ? routeIsPhysicalAssembly(points, board, wireDiameter(wire))
    : routeIsPhysical(points, board, wireDiameter(wire));
  if (!valid) return null;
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
  result.throughHoles = 'schemaVersion' in board
    ? assemblyThroughHoles(result, points, board)
    : detectSolderedThroughHoles(result, points, board);
  return result;
}

/** Does a proposed route physically pass through a drilled board hole? */
export function routeThroughHoles(wire: WirePath, board: BoardDefinition | ProjectDocument): ThroughHoleJoint[] {
  return 'schemaVersion' in board
    ? assemblyThroughHoles(wire, wire.points, board)
    : detectSolderedThroughHoles(wire, wire.points, board);
}

/** A pointer preview is untrusted transient geometry until committed.
 * It may change only the editable route geometry, never its electrical net,
 * starting anchor, ownership, or wire diameter. */
export function isPhysicalWireEdit(
  current:WirePath,next:WirePath,project:ProjectDocument,
):boolean {
  if(current.id!==next.id||current.netId!==next.netId||
     wireDiameter(current)!==wireDiameter(next)||
     current.start.kind!==next.start.kind||
     current.start.boardId!==next.start.boardId||
     current.start.hole.column!==next.start.hole.column||
     current.start.hole.row!==next.start.hole.row||
     current.end.kind!==next.end.kind)return false;
  if(!Array.isArray(next.points)||next.points.length<2||
     next.points.some(p=>p.length!==3||!p.every(Number.isFinite))||
     !Array.isArray(next.heading)||next.heading.length!==2||
     !next.heading.every(Number.isFinite))return false;
  if(!samePoint(current.points[0],next.points[0]))return false;
  if(next.points.length===current.points.length&&
    next.points.every((point,index)=>samePoint(point,current.points[index])))return false;
  return routeIsPhysicalAssembly(next.points,project,wireDiameter(current));
}
