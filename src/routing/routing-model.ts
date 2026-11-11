import type {ProjectDocument} from '../domain/document';
import {assemblyBoards} from '../domain/document';
import {analyzeElectrical} from '../domain/electrical';
import {validateWireProposal,type ComponentObstacle} from '../wiring/engine/collisions';
import type {PhysicalWire} from '../wiring/model/wire';

/** TypeScript contains no routing search. All paths and scores come from Rust. */
export type RouteSide='both'|'top'|'bottom';
export interface RouteSettings {
  allowBareWire:boolean;bareWirePowerGround:boolean;bareWireOtherNets:boolean;
  side:RouteSide;maxLevels:number;maximumHeightMm:number;
  diameterMm:number;clearanceMm:number;budgetSeconds:number;
  congestionAvoidance:number;detourTolerance:number;flatSearchEffort:number;
  scope:'all'|'selected';selectedNet:string|null;
}
export interface RouteStatistics {
  sides:number;levels:number;bends:number;transitions:number;
  congestion:number;length:number;connected:number;unrouted:number;
  heightChanges?:number;peakLevel?:number;raisedDistance?:number;raisedSegments?:number;
}
export interface RouteCandidate {
  id:string;wires:PhysicalWire[];stats:RouteStatistics;score:number;
  unroutedNets:string[];signature:string;
  /** Wires from Rust that the independent editor validator removed. */
  rejectedWireCount?:number;
}
export interface RouteProgress {
  phase:'preparing'|'searching'|'validating';
  completedAttempts:number;totalAttempts:number;
  currentLink:number;totalLinks:number;netId:string|null;
  candidatesFound:number;expandedNodes:number;routeProbes?:number;
  elapsedMs:number;budgetMs:number;stageLevels?:number;provisionalConflicts?:number;
}
export const DEFAULT_ROUTE_SETTINGS:RouteSettings={
  allowBareWire:false,bareWirePowerGround:true,bareWireOtherNets:false,side:'both',maxLevels:4,maximumHeightMm:8,diameterMm:.54,clearanceMm:.12,
  budgetSeconds:60,congestionAvoidance:70,detourTolerance:70,
  flatSearchEffort:60,scope:'all',selectedNet:null,
};

/** Cache version changes whenever the Rust solver's semantics change.
 * Candidate safety must still be checked against existing manual wiring. */
export function physicalRoutingKey(document:ProjectDocument):string{
  return JSON.stringify({
    solverVersion:'p7-rebuild-8-pin-trimming',id:document.id,
    boards:assemblyBoards(document),placements:document.placements,
    components:document.kicad?.components.map(c=>[c.id,c.pins,c.footprint]),
    footprints:document.kicad?.footprints,
  });
}
export function candidateValid(document:ProjectDocument,candidate:RouteCandidate,
  obstacles:readonly ComponentObstacle[]=[]):boolean{
  if(candidate.wires.some(w=>document.wires.some(existing=>existing.id===w.id)))return false;
  const occupied=[...document.wires];
  for(const wire of candidate.wires){
    // Physical collision checks do not establish that a route has two actual
    // soldered terminals. Open/degenerate paths are not valid candidates.
    if(wire.end.kind!=='connected'||wire.points.length<2)return false;
    if(occupied.some(existing=>existing.id===wire.id))return false;
    if(validateWireProposal(document,wire,occupied,obstacles).length)return false;
    occupied.push(wire);
  }
  const result=analyzeElectrical({...document,wires:occupied});
  return !result.faults.some(f=>f.code==='short') &&
    candidate.wires.every(w=>result.wireNets[w.id]!=null);
}


export function compareRouteCandidates(a:RouteCandidate,b:RouteCandidate):number {
  return a.stats.unrouted-b.stats.unrouted ||
    (a.stats.peakLevel??a.stats.levels)-(b.stats.peakLevel??b.stats.levels) ||
    a.stats.sides-b.stats.sides ||
    (a.stats.heightChanges??0)-(b.stats.heightChanges??0) ||
    (a.stats.raisedDistance??0)-(b.stats.raisedDistance??0) ||
    (a.stats.raisedSegments??0)-(b.stats.raisedSegments??0) || a.score-b.score;
}

