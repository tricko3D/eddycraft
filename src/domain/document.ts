import { DEFAULT_WIRE_DIAMETER_MM, type Heading, type Vec3 } from './geometry';

export interface BoardDefinition {
  id: string;
  label: string;
  columns: number;
  rows: number;
  pitchMm: number;
  thicknessMm: number;
  holeRadiusMm: number;
  padOuterRadiusMm: number;
}

export interface BoardHole {
  column: number;
  row: number;
}

/** A soldered conductor passes through an actual drilled board hole to the underside.
 * The backing pad of an unplated perfboard does NOT become a plated via.
 * This represents a physical soldered joint, not KiCad net connectivity.
 */
export interface ThroughHoleJoint {
  id: string;
  kind: 'solderedThroughHole';
  hole: BoardHole;
  side: 'bottom';
}

export interface WirePath {
  id: string;
  netId: string | null;
  /** Insulated outside diameter in mm. Optional only for backwards compatibility. */
  diameterMm?: number;
  /** Optional for projects saved before underside routing was introduced. */
  throughHoles?: ThroughHoleJoint[];
  points: Vec3[];
  heading: Heading;
  start: { kind: 'boardHole'; hole: BoardHole };
  end: { kind: 'open' };
}

export interface ProjectDocument {
  schemaVersion: 1;
  id: string;
  name: string;
  board: BoardDefinition;
  wires: WirePath[];
}

export const DEFAULT_WIRE_DIAMETER = DEFAULT_WIRE_DIAMETER_MM;

export const DEFAULT_BOARD: BoardDefinition = {
  id: 'perfboard-23x15',
  label: 'Perfboard 23 × 15',
  columns: 23,
  rows: 15,
  pitchMm: 2.54,
  thicknessMm: 1.6,
  holeRadiusMm: 0.52,
  padOuterRadiusMm: 0.95,
};

export function createDocument(): ProjectDocument {
  return {
    schemaVersion: 1,
    id: crypto.randomUUID(),
    name: 'Untitled assembly',
    board: { ...DEFAULT_BOARD },
    wires: [],
  };
}

export function holePosition(board: BoardDefinition, hole: BoardHole): Vec3 {
  if (!Number.isInteger(hole.column) || !Number.isInteger(hole.row)
    || hole.column < 0 || hole.row < 0
    || hole.column >= board.columns || hole.row >= board.rows) {
    throw new Error('Hole outside board bounds');
  }
  return [
    (hole.column - (board.columns - 1) / 2) * board.pitchMm,
    0,
    (hole.row - (board.rows - 1) / 2) * board.pitchMm,
  ];
}

export function isProjectDocument(input: unknown): input is ProjectDocument {
  if (!input || typeof input !== 'object') return false;
  const candidate = input as Partial<ProjectDocument>;
  if (candidate.schemaVersion !== 1 || typeof candidate.id !== 'string'
    || typeof candidate.name !== 'string' || !candidate.board
    || !Array.isArray(candidate.wires)) return false;
  const b = candidate.board;
  if (typeof b.id !== 'string' || typeof b.label !== 'string'
    || !Number.isInteger(b.columns) || !Number.isInteger(b.rows)
    || b.columns < 2 || b.rows < 2 || b.columns > 100 || b.rows > 100
    || !Number.isFinite(b.pitchMm) || b.pitchMm <= 0
    || !Number.isFinite(b.thicknessMm) || b.thicknessMm <= 0
    || !Number.isFinite(b.holeRadiusMm) || b.holeRadiusMm <= 0
    || !Number.isFinite(b.padOuterRadiusMm)
    || b.padOuterRadiusMm <= b.holeRadiusMm
    || b.holeRadiusMm >= b.pitchMm / 2) return false;
  return candidate.wires.every((wire) =>
    wire && typeof wire.id === 'string'
    && (wire.diameterMm === undefined || (typeof wire.diameterMm === 'number'
      && Number.isFinite(wire.diameterMm) && wire.diameterMm > 0 && wire.diameterMm <= 5))
    && (wire.throughHoles === undefined || (Array.isArray(wire.throughHoles) &&
      wire.throughHoles.every((joint: ThroughHoleJoint) =>
        joint && typeof joint.id === 'string' && joint.kind === 'solderedThroughHole'
        && joint.side === 'bottom' && Number.isInteger(joint.hole?.row)
        && Number.isInteger(joint.hole?.column)
        && joint.hole.row >= 0 && joint.hole.row < b.rows
        && joint.hole.column >= 0 && joint.hole.column < b.columns)))
    && (wire.netId === null || typeof wire.netId === 'string')
    && Array.isArray(wire.points) && wire.points.length >= 2
    && wire.points.every((p) => Array.isArray(p) && p.length === 3
      && p.every((n) => typeof n === 'number' && Number.isFinite(n)))
    && Array.isArray(wire.heading) && wire.heading.length === 2
    && wire.heading.every((n) => typeof n === 'number' && Number.isFinite(n))
    && wire.start?.kind === 'boardHole'
    && Number.isInteger(wire.start.hole?.column)
    && Number.isInteger(wire.start.hole?.row)
    && wire.end?.kind === 'open'
  );
}
