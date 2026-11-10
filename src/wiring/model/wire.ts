import type {BoardHole} from '../../domain/document';
import type {Vec3} from '../../domain/geometry';

/** V2 physical data, no KiCad net IDs or automatically inferred connections. */
export interface WireAnchor {
  boardId:string;
  hole:Pick<BoardHole,'column'|'row'>;
  face:'top'|'bottom';
}
export type WireEndpoint = {kind:'open'} | {kind:'connected';anchor:WireAnchor};
export interface PhysicalWire {
  id:string;
  diameterMm:number;
  points:Vec3[];
  start:WireAnchor;
  end:WireEndpoint;
  /** Explicit construction type. Legacy wires are insulated. */
  construction?:'insulated'|'bareWire';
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
