import type {ProjectDocument} from '../domain/document';
import {assemblyBoards} from '../domain/document';
import {analyzeElectrical} from '../domain/electrical';
import type {ElectricalAirwire,ElectricalPin} from '../domain/electrical';
import {anchorPoint} from '../wiring/engine/connections';
import {simplify} from '../wiring/engine/geometry';
import {validateWireProposal,type ComponentObstacle,type RouteCollision} from '../wiring/engine/collisions';
import type {PhysicalWire,WireAnchor} from '../wiring/model/wire';
import type {Vec3} from '../domain/geometry';
import type {RouteCandidate,RouteSettings,RouteProgress} from './autorouter';

export type RouteProbeReason=RouteCollision['code'];
export interface SimpleRouteProbe {
  viable:boolean;
  combinationsTried:number;
  validFace:'top'|'bottom'|null;
  validLevel:number|null;
  validBends:number|null;
  /** Collision counts are from rejected *candidate geometries*, not unique physical obstacles. */
  collisionCounts:Partial<Record<RouteProbeReason,number>>;
}
export interface UnresolvedLinkDiagnostic {
  netId:string;
  from:string;
  to:string;
  fromHole:string|null;
  toHole:string|null;
  withoutGeneratedWires:SimpleRouteProbe;
  withGeneratedWires:SimpleRouteProbe;
  finding:'blocked-by-generated-wiring'|'simple-route-missed'|
    'no-simple-route'|'missing-physical-contact';
}
export interface RoutingDebugReport {
  format:'protocad-route-diagnostics-v1';
  createdAt:string;
  document:{name:string;boardCount:number;componentCount:number;
    existingWireCount:number;generatedWireCount:number};
  settings:RouteSettings;
  candidate:{id:string;score:number;stats:RouteCandidate['stats'];unroutedNets:string[]};
  progress:RouteProgress|null;
  initialAirwireCount:number;
  remainingAirwireCount:number;
  summary:{blockedByGenerated:number;missedSimple:number;
    noSimpleRoute:number;missingContact:number};
  links:UnresolvedLinkDiagnostic[];
  notes:string[];
}
const emptyProbe=():SimpleRouteProbe=>({
  viable:false,combinationsTried:0,validFace:null,validLevel:null,
  validBends:null,collisionCounts:{},
});
const contactText=(pin:ElectricalPin|undefined)=>{
  if(!pin?.hole)return null;
  return [pin.boardId,pin.hole.column,pin.hole.row].join(':');
};
const pinText=(pin:ElectricalPin|undefined,id:string)=>
  pin?pin.reference+':'+pin.padNumber:id;

/**
 * Diagnostic-only probe. Try both L orientations at each allowed elevation.
 * It tests ordinary physical wire validators, but does not claim that failing
 * every simple L means no more complex A* route could exist.
 */
export function probeSimpleRoutes(document:ProjectDocument,
  airwire:ElectricalAirwire,pins:Map<string,ElectricalPin>,
  settings:RouteSettings,obstacles:readonly ComponentObstacle[],
  occupied:readonly PhysicalWire[]):SimpleRouteProbe{
  const fromPin=pins.get(airwire.fromPinId);
  const toPin=pins.get(airwire.toPinId);
  const result=emptyProbe();
  if(!fromPin?.hole||!toPin?.hole)return result;
  const boards=assemblyBoards(document);
  const thick=Math.max(...boards.map(b=>b.definition.thicknessMm));
  const step=Math.max(settings.diameterMm+settings.clearanceMm*2,.78);
  const faces:('top'|'bottom')[]=settings.side==='both'
    ?['bottom','top']:[settings.side];
  for(const face of faces){
    const startAnchor:WireAnchor={
      boardId:fromPin.boardId,hole:fromPin.hole,face,
    };
    const endAnchor:WireAnchor={
      boardId:toPin.boardId,hole:toPin.hole,face,
    };
    const a=anchorPoint(document,startAnchor),b=anchorPoint(document,endAnchor);
    if(!a||!b)continue;
    const surface=face==='top'?.06:-thick-.06;
    const sign=face==='top'?1:-1;
    const heightCap=Math.max(0,Math.min(settings.maxLevels,
      Math.floor(settings.maximumHeightMm/step)));
    for(let level=0;level<heightCap;level++){
      const y=surface+sign*step*(level+1);
      const xFirst:Vec3=[b[0],y,a[2]];
      const zFirst:Vec3=[a[0],y,b[2]];
      for(const corner of [xFirst,zFirst]){
        const points=simplify([a,[a[0],y,a[2]],corner,[b[0],y,b[2]],b]);
        const wire:PhysicalWire={
          id:'diagnostic-probe',start:startAnchor,
          end:{kind:'connected',anchor:endAnchor},
          diameterMm:settings.diameterMm,points,
        };
        result.combinationsTried++;
        const faults=validateWireProposal(document,wire,occupied,obstacles);
        if(!faults.length){
          result.viable=true;
          result.validFace=face;
          result.validLevel=level+1;
          result.validBends=Math.max(0,points.length-2);
          return result;
        }
        // Count each failure code once per tested path, not once per segment.
        for(const code of new Set(faults.map(fault=>fault.code)))
          result.collisionCounts[code]=(result.collisionCounts[code]??0)+1;
      }
    }
  }
  return result;
}

/** Compare a single simple physical route in isolation vs. after the chosen
 * candidate's wiring. This makes greedy-order congestion measurable. */
export function diagnoseRoutingCandidate(
  document:ProjectDocument,settings:RouteSettings,candidate:RouteCandidate,
  obstacles:readonly ComponentObstacle[]=[],progress:RouteProgress|null=null,
):RoutingDebugReport{
  const baseline=analyzeElectrical(document);
  const withCandidate={...document,wires:[...document.wires,...candidate.wires]};
  const graph=analyzeElectrical(withCandidate);
  const pins=new Map(graph.pins.map(pin=>[pin.id,pin]));
  const remaining=graph.airwires.filter(airwire=>
    settings.scope==='all'||airwire.netId===settings.selectedNet);
  const links:UnresolvedLinkDiagnostic[]=remaining.map(airwire=>{
    const fromPin=pins.get(airwire.fromPinId),toPin=pins.get(airwire.toPinId);
    const withoutGeneratedWires=probeSimpleRoutes(
      document,airwire,pins,settings,obstacles,document.wires);
    const withGeneratedWires=probeSimpleRoutes(
      document,airwire,pins,settings,obstacles,withCandidate.wires);
    const finding:UnresolvedLinkDiagnostic['finding']=
      !fromPin?.hole||!toPin?.hole?'missing-physical-contact':
      withGeneratedWires.viable?'simple-route-missed':
      withoutGeneratedWires.viable?'blocked-by-generated-wiring':'no-simple-route';
    return {
      netId:airwire.netId,from:pinText(fromPin,airwire.fromPinId),
      to:pinText(toPin,airwire.toPinId),
      fromHole:contactText(fromPin),toHole:contactText(toPin),
      withoutGeneratedWires,withGeneratedWires,finding,
    };
  });
  const count=(finding:UnresolvedLinkDiagnostic['finding'])=>
    links.filter(link=>link.finding===finding).length;
  return {
    format:'protocad-route-diagnostics-v1',
    createdAt:new Date().toISOString(),
    document:{
      name:document.name,boardCount:assemblyBoards(document).length,
      componentCount:document.kicad?.components.length??0,
      existingWireCount:document.wires.length,
      generatedWireCount:candidate.wires.length,
    },
    settings,candidate:{id:candidate.id,score:candidate.score,
      stats:candidate.stats,unroutedNets:candidate.unroutedNets},
    progress,
    initialAirwireCount:baseline.airwires.length,
    remainingAirwireCount:remaining.length,
    summary:{
      blockedByGenerated:count('blocked-by-generated-wiring'),
      missedSimple:count('simple-route-missed'),
      noSimpleRoute:count('no-simple-route'),
      missingContact:count('missing-physical-contact'),
    },
    links,
    notes:[
      'A simple-route probe tries the two L-shaped Manhattan paths at each configured elevation on permitted faces.',
      'If an isolated L works but not after candidate wiring, earlier generated conductors block a simple route.',
      'If an L remains valid after candidate wiring, the search has missed a simple available connection.',
      'If no L works, it may still be possible to route via a Z, more bends, a detour, or a different net order.',
      'Collision counts count rejected trial paths, not unique collisions or guaranteed causes.',
      'This is a debugging report. It does not modify the circuit or relax physical safety rules.',
    ],
  };
}
