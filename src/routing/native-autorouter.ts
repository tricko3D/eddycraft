import {assemblyBoards,type ProjectDocument} from '../domain/document';
import {boardPhysicalSize} from '../domain/board-assembly';
import {analyzeElectrical,electricalForProject} from '../domain/electrical';
import type {PhysicalWire,WireAnchor} from '../wiring/model/wire';
import type {ComponentObstacle} from '../wiring/engine/collisions';
import {candidateValid,type RouteCandidate,
  type RouteSettings} from './routing-model';

type AnchorGroup={id:string;groups:WireAnchor[][]};
export interface NativeRoutingRequest{
  requestId:number;
  boards:{
    id:string;columns:number;rows:number;pitchMm:number;thicknessMm:number;
    holeRadiusMm:number;widthMm:number;depthMm:number;positionMm:[number,number];
    rotationQuarterTurns:number;
  }[];
  nets:AnchorGroup[];
  /** Every placed KiCad contact, including pads outside this routing scope,
   * prevents accidental cross-net solder bridges. */
  pinPads:{boardId:string;hole:{column:number;row:number};netId:string}[];
  existingWires:PhysicalWire[];
  obstacles:Pick<ComponentObstacle,'min'|'max'>[];
  settings:{
    side:RouteSettings['side'];maxLevels:number;maximumHeightMm:number;
    diameterMm:number;clearanceMm:number;alternatives:number;
    budgetSeconds:number;congestionAvoidance:number;
    detourTolerance:number;flatSearchEffort:number;
  };
}
export interface NativeResult{
  candidates:RouteCandidate[];
  missingContacts:string[];
  limited:boolean;
  reason?:string|null;
  attempts:number;
}
const address=(a:WireAnchor)=>a.boardId+':'+a.hole.column+':'+a.hole.row;
function pushAnchor(group:Map<string,WireAnchor>,anchor:WireAnchor){
  if(!group.has(address(anchor)))group.set(address(anchor),anchor);
}
export function buildNativeRequest(document:ProjectDocument,settings:RouteSettings,
  obstacles:readonly ComponentObstacle[],requestId:number):{
    request:NativeRoutingRequest;missingContacts:string[];
  }{
  const graph=electricalForProject(document);
  const connected=new Map<string,Map<string,Map<string,WireAnchor>>>();
  const missingContacts=new Set<string>();
  const add=(net:string,root:string,anchor:WireAnchor)=>{
    let groups=connected.get(net);
    if(!groups){groups=new Map();connected.set(net,groups);}
    let holes=groups.get(root);
    if(!holes){holes=new Map();groups.set(root,holes);}
    // Both faces are valid electrical access to a through-hole conductor.
    pushAnchor(holes,{...anchor,face:'bottom'});
  };
  for(const pin of graph.pins){
    if(settings.scope==='selected'&&pin.netId!==settings.selectedNet)continue;
    if(!pin.hole){missingContacts.add(pin.netId);continue;}
    const root=graph.groups[pin.id];
    if(!root){missingContacts.add(pin.netId);continue;}
    add(pin.netId,root,{boardId:pin.boardId,hole:pin.hole,face:'bottom'});
  }
  for(const wire of document.wires){
    const net=graph.wireNets[wire.id];
    if(!net||(settings.scope==='selected'&&net!==settings.selectedNet))continue;
    const root=graph.groups['wire:'+wire.id];
    if(!root)continue;
    add(net,root,wire.start);
    if(wire.end.kind==='connected')add(net,root,wire.end.anchor);
    if(wire.solderBridgeStart)add(net,root,wire.solderBridgeStart);
  }
  const nets=[...connected.entries()].map(([id,groups])=>({
    id,groups:[...groups.values()].map(holes=>[...holes.values()]),
  })).filter(net=>net.groups.length>1);
  const airwireNets=new Set(graph.airwires.filter(air=>
    settings.scope==='all'||air.netId===settings.selectedNet).map(air=>air.netId));
  for(const net of airwireNets)
    if(!nets.some(candidate=>candidate.id===net))missingContacts.add(net);

  const request:NativeRoutingRequest={
    requestId,
    boards:assemblyBoards(document).map(board=>{
      const [widthMm,depthMm]=boardPhysicalSize(board.definition);
      return {
        id:board.id,columns:board.definition.columns,rows:board.definition.rows,
        pitchMm:board.definition.pitchMm,
        thicknessMm:board.definition.thicknessMm,
        holeRadiusMm:board.definition.holeRadiusMm,
        widthMm,depthMm,positionMm:board.positionMm,
        rotationQuarterTurns:board.rotationQuarterTurns,
      };
    }),
    nets,pinPads:graph.pins.filter(pin=>Boolean(pin.hole)).map(pin=>({
      boardId:pin.boardId,hole:pin.hole!,netId:pin.netId,
    })),existingWires:document.wires,
    obstacles:obstacles.map(o=>({min:o.min,max:o.max})),
    settings:{
      side:settings.side,maxLevels:settings.maxLevels,
      maximumHeightMm:settings.maximumHeightMm,diameterMm:settings.diameterMm,
      clearanceMm:settings.clearanceMm,alternatives:10,
      budgetSeconds:settings.budgetSeconds,
      congestionAvoidance:settings.congestionAvoidance,
      detourTolerance:settings.detourTolerance,
      flatSearchEffort:settings.flatSearchEffort,
    },
  };
  return {request,missingContacts:[...missingContacts]};
}

/** Rust is the sole route generator. This is a safety boundary: a candidate
 * cannot be presented or applied unless the existing editor's native wire
 * semantics and electrical constraints also accept it. */
export function acceptNativeCandidate(document:ProjectDocument,
  settings:RouteSettings,candidate:RouteCandidate,
  obstacles:readonly ComponentObstacle[]):RouteCandidate|null{
  if(!candidate?.wires?.length||
    !candidateValid(document,candidate,obstacles))return null;
  const baseline=analyzeElectrical(document);
  const resulting=analyzeElectrical({...document,
    wires:[...document.wires,...candidate.wires]});
  const selected=(netId:string)=>settings.scope==='all'||netId===settings.selectedNet;
  const original=baseline.airwires.filter(a=>selected(a.netId)).length;
  const remaining=resulting.airwires.filter(a=>selected(a.netId));
  // Never trust approximate Rust stats as the source of truth for completion.
  // The same electrical graph used for the viewport decides completeness.
  const unrouted=remaining.length;
  if(unrouted>original)return null;
  const stats={...candidate.stats,connected:original-unrouted,unrouted};
  return {
    ...candidate,stats,score:candidate.score,
    unroutedNets:[...new Set(remaining.map(a=>a.netId))],
  };
}
