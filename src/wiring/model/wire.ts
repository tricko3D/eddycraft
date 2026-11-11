import type {BoardHole} from '../../domain/document';
import type {Vec3} from '../../domain/geometry';

/** V2 physical data, no KiCad net IDs or automatically inferred connections. */
export interface WireAnchor {
  boardId:string;
  hole:Pick<BoardHole,'column'|'row'>;
  face:'top'|'bottom';
}
export type WireEndpoint = {kind:'open'} | {kind:'connected';anchor:WireAnchor};
/** Bare metal on an otherwise insulated conductor, each interval belongs to one segment. */
export interface ExposedWireInterval {
  segmentIndex:number;startT:number;endT:number;
}
export interface PhysicalWire {
  id:string;
  diameterMm:number;
  points:Vec3[];
  start:WireAnchor;
  end:WireEndpoint;
  /** Explicit construction type. Legacy wires are insulated. */
  construction?:'insulated'|'bareWire';
  exposedIntervals?:ExposedWireInterval[];
  /** A short surface solder bridge from an adjacent pad into the end pad. */
  solderBridgeStart?:WireAnchor;
}
export interface PhysicalSolder {
  id:string;
  kind:'wire-wire'|'wire-hole';
  wireIds:string[];
  anchor?:WireAnchor;
  pointMm?:Vec3;
}
