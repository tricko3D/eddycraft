import type {ProjectDocument} from '../domain/document';
import {assemblyBoards} from '../domain/document';
import {analyzeElectrical} from '../domain/electrical';
import {validateWireProposal,type ComponentObstacle} from '../wiring/engine/collisions';
import type {PhysicalWire,WireAnchor} from '../wiring/model/wire';
import {anchorForHole,anchorPoint} from '../wiring/engine/connections';

/** TypeScript contains routing UI contracts only. All path search, diagnostics
 * and candidate scoring belong exclusively to the Rust Tauri backend. */
export type RouteSide = 'both'|'top'|'bottom';
export type RouteTechnique = 'bareWire'|'solderBridge'|'sharedJoint';
export const DEFAULT_TECHNIQUE_ORDER:RouteTechnique[]=['bareWire','solderBridge','sharedJoint'];
export function normalizeTechniqueOrder(input:unknown):RouteTechnique[]{
  if(!Array.isArray(input))return [...DEFAULT_TECHNIQUE_ORDER];
  const valid=DEFAULT_TECHNIQUE_ORDER.filter(item=>input.includes(item));
  return valid.length===DEFAULT_TECHNIQUE_ORDER.length &&
    new Set(input).size===DEFAULT_TECHNIQUE_ORDER.length?
      input as RouteTechnique[]:[...DEFAULT_TECHNIQUE_ORDER];
}
export type RouteMetric = 'sides'|'levels'|'bends'|'transitions'|'congestion'|'length';
export type RouteWeights = Record<RouteMetric,number>;
export type RoutePreset = 'easy'|'flat'|'single'|'compact'|'custom';
export interface RouteSettings {
  preset:RoutePreset;
  weights:RouteWeights;
  techniqueOrder:RouteTechnique[];
  side:RouteSide;
  maxLevels:number;
  maximumHeightMm:number;
  diameterMm:number;
  clearanceMm:number;
  alternatives:number;
  budgetSeconds:number;
  deepSearch:boolean;
  scope:'all'|'selected';
  selectedNet:string|null;
}
export interface RouteStatistics {
  sides:number;levels:number;bends:number;transitions:number;
  congestion:number;length:number;connected:number;unrouted:number;
}
export interface RouteCandidate {
  id:string;wires:PhysicalWire[];stats:RouteStatistics;score:number;
  unroutedNets:string[];signature:string;
}
export interface RouteProgress {
  phase:'preparing'|'searching'|'validating';
  completedAttempts:number;
  totalAttempts:number;
  currentLink:number;
  totalLinks:number;
  netId:string|null;
  candidatesFound:number;
  expandedNodes:number;
  elapsedMs:number;
  budgetMs:number;
}
export const ROUTE_PRESETS:Record<Exclude<RoutePreset,'custom'>,RouteWeights>={
  easy:{sides:85,levels:80,bends:90,transitions:75,congestion:65,length:15},
  flat:{sides:40,levels:100,bends:80,transitions:50,congestion:65,length:25},
  single:{sides:100,levels:45,bends:65,transitions:100,congestion:60,length:15},
  compact:{sides:25,levels:35,bends:45,transitions:30,congestion:35,length:100},
};
export const DEFAULT_ROUTE_SETTINGS:RouteSettings={
  preset:'easy',weights:{...ROUTE_PRESETS.easy},techniqueOrder:[...DEFAULT_TECHNIQUE_ORDER],side:'both',maxLevels:4,
  maximumHeightMm:8,diameterMm:.54,clearanceMm:.12,alternatives:5,
  budgetSeconds:90,deepSearch:false,scope:'all',selectedNet:null,
};

/** The geometry cache key does not change on an ordinary wire edit, but every
 * cached solution is revalidated before preview and before application. */
export function physicalRoutingKey(document:ProjectDocument):string{
  return JSON.stringify({
    solverVersion:'p7-rust-only-v4',
    id:document.id,boards:assemblyBoards(document),placements:document.placements,
    components:document.kicad?.components.map(c=>[c.id,c.pins,c.footprint]),
    footprints:document.kicad?.footprints,
  });
}

/** Existing manual-editor safety validation, not a path search algorithm.
 * Rust proposals are never accepted if they fail current editor invariants. */
export function candidateValid(document:ProjectDocument,candidate:RouteCandidate,
  obstacles:readonly ComponentObstacle[]=[]):boolean{
  if(candidate.wires.some(w=>document.wires.some(existing=>existing.id===w.id)))return false;
  // The collision engine validates segments, but a single-point wire has
  // no segments to examine. Reject malformed native candidates explicitly.
  const placedAt=(anchor:WireAnchor,point:PhysicalWire['points'][number]):boolean=>{
    if(!anchorForHole(document,{...anchor.hole,boardId:anchor.boardId,side:anchor.face}))
      return false;
    const expected=anchorPoint(document,anchor);
    return !!expected&&expected.every((value,i)=>Math.abs(point[i]-value)<.04);
  };
  const occupied=[...document.wires];
  for(const wire of candidate.wires){
    if(!Number.isFinite(wire.diameterMm)||wire.diameterMm<=0||
      wire.points.length<2||
      wire.points.some(point=>point.length!==3||
        point.some(value=>!Number.isFinite(value)))||
      !placedAt(wire.start,wire.points[0])||
      (wire.end.kind==='connected'&&
        !placedAt(wire.end.anchor,wire.points[wire.points.length-1])))return false;
    if(validateWireProposal(document,wire,occupied,obstacles).length)return false;
    occupied.push(wire);
  }
  return !analyzeElectrical({...document,wires:occupied})
    .faults.some(f=>f.code==='short');
}
