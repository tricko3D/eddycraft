import {assemblyBoards,type ProjectDocument} from '../domain/document';
import {boardPhysicalSize} from '../domain/board-assembly';
import {analyzeElectrical,electricalForProject} from '../domain/electrical';
import type {PhysicalWire,WireAnchor} from '../wiring/model/wire';
import {validateWireProposal,type ComponentObstacle} from '../wiring/engine/collisions';
import {candidateValid,type RouteCandidate,
  type RouteSettings} from './routing-model';

type AnchorGroup={id:string;groups:WireAnchor[][]};
export interface NativeRoutingRequest{
  requestId:number;
  iterationOffset?:number;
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
    detourTolerance:number;flatSearchEffort:number;allowBareWire:boolean;
    bareWirePowerGround:boolean;bareWireOtherNets:boolean;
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
    requestId,iterationOffset:0,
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
      allowBareWire:settings.allowBareWire??false,
      bareWirePowerGround:settings.bareWirePowerGround??true,
      bareWireOtherNets:settings.bareWireOtherNets??false,
    },
  };
  return {request,missingContacts:[...missingContacts]};
}

/** Why the editor refused a generated Rust wire. These failures are
 * diagnostics, never permission to bypass physical or electrical rules. */
export interface NativeWireRejection{
  wireId:string;reasons:string[];
}
export interface NativeCandidateReview{
  accepted:RouteCandidate|null;
  rejected:NativeWireRejection[];
  originalWires:number;
}

/** Check every native result against the *editor's* physical model.
 * A single bad generated wire must not erase independent valid routes:
 * retain an electrically safe subset, and report exactly what was removed.
 * No routing search or replacement geometry happens in TypeScript. */
export function reviewNativeCandidate(document:ProjectDocument,
  settings:RouteSettings,candidate:RouteCandidate,
  obstacles:readonly ComponentObstacle[]):NativeCandidateReview{
  const originalWires=candidate?.wires?.length??0;
  const rejected:NativeWireRejection[]=[];
  if(!originalWires)return {accepted:null,rejected,originalWires};
  const baseline=analyzeElectrical(document);
  const selected=(netId:string)=>settings.scope==='all'||netId===settings.selectedNet;
  const original=baseline.airwires.filter(a=>selected(a.netId)).length;
  const baselineShorts=new Set(baseline.faults
    .filter(f=>f.code==='short').map(f=>f.message));
  let kept:PhysicalWire[]=[];
  const occupied=[...document.wires];
  const seen=new Set(occupied.map(w=>w.id));
  let graph=baseline;
  // The native plan is usually valid. Keep the fast path unchanged.
  if(candidateValid(document,candidate,obstacles)){
    const resulting=analyzeElectrical({...document,wires:occupied.concat(candidate.wires)});
    const remaining=resulting.airwires.filter(a=>selected(a.netId));
    if(remaining.length>=original)return {accepted:null,rejected,originalWires};
    // Even physically valid geometry may include isolated exploratory
    // conductors. Such wires have no KiCad net and must never appear orange
    // in an otherwise applicable route.
    if(candidate.wires.every(w=>resulting.wireNets[w.id]!=null))
      return {accepted:{...candidate,stats:{...candidate.stats,
      connected:original-remaining.length,unrouted:remaining.length},
      unroutedNets:[...new Set(remaining.map(a=>a.netId))]},
      rejected,originalWires};
  }
  for(const wire of candidate.wires){
    const reasons:string[]=[];
    if(wire.end.kind!=='connected'||wire.points.length<2)
      reasons.push('open-or-degenerate-wire');
    if(seen.has(wire.id))reasons.push('duplicate-wire-id');
    if(!reasons.length){
      const collisions=validateWireProposal(document,wire,occupied,obstacles);
      for(const collision of collisions){
        reasons.push(collision.code+' segment '+collision.index+
          (collision.otherWireId?' vs '+collision.otherWireId:'')+
          (collision.componentId?' vs component '+collision.componentId:''));
      }
    }
    let nextGraph:ReturnType<typeof analyzeElectrical>|null=null;
    if(!reasons.length){
      nextGraph=analyzeElectrical({...document,wires:occupied.concat(wire)});
      const addedShorts=nextGraph.faults.filter(f=>f.code==='short'&&
        !baselineShorts.has(f.message));
      if(addedShorts.length)reasons.push(...addedShorts.slice(0,2).map(f=>f.message));
    }
    if(reasons.length){
      rejected.push({wireId:wire.id,reasons});
      continue;
    }
    seen.add(wire.id);kept.push(wire);occupied.push(wire);
    graph=nextGraph!;
  }
  // A rejected cross-board wire can leave valid but unconnected helper
  // geometry behind. Remove wire fragments that belong to no electrical net.
  graph=analyzeElectrical({...document,wires:[...document.wires,...kept]});
  const unassigned=kept.filter(w=>graph.wireNets[w.id]==null);
  if(unassigned.length){
    for(const wire of unassigned)rejected.push({
      wireId:wire.id,reasons:['not connected to an electrical net'],
    });
    kept=kept.filter(w=>graph.wireNets[w.id]!=null);
    graph=analyzeElectrical({...document,wires:[...document.wires,...kept]});
  }
  const remaining=graph.airwires.filter(a=>selected(a.netId));
  const connected=original-remaining.length;
  // Don't present isolated stubs as a routing solution.
  if(!kept.length||connected<=0||remaining.length>original)
    return {accepted:null,rejected,originalWires};
  const length=kept.reduce((sum,w)=>sum+w.points.slice(1).reduce(
    (subtotal,p,i)=>subtotal+Math.hypot(p[0]-w.points[i][0],
      p[1]-w.points[i][1],p[2]-w.points[i][2]),0),0);
  const bends=kept.reduce((sum,w)=>sum+Math.max(0,w.points.length-2),0);
  const sides=new Set(kept.map(w=>w.start.face)).size;
  let peakLevel=0,raisedDistance=0,raisedSegments=0,heightChanges=0;
  const thickness=Math.max(0,...assemblyBoards(document).map(b=>b.definition.thicknessMm));
  const clearance=Math.max(.1,settings.clearanceMm);
  const terminalFaces=new Map<string,Set<string>>();
  for(const wire of kept){
    if(!wire.solderBridgeStart)for(let i=1;i<wire.points.length;i++){
      const a=wire.points[i-1],b=wire.points[i];
      if(i>1&&i<wire.points.length-1&&Math.abs(a[1]-b[1])>1e-5)heightChanges++;
      const height=wire.start.face==='top'?Math.max(a[1],b[1])-.06:
        -Math.min(a[1],b[1])-thickness-.06;
      const level=Math.max(0,Math.round((height-wire.diameterMm/2-clearance)/
        (wire.diameterMm+2*clearance)));
      peakLevel=Math.max(peakLevel,level);
      if(level>0){raisedDistance+=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]);raisedSegments++;}
    }
    const anchors=[wire.start,
      ...(wire.end.kind==='connected'?[wire.end.anchor]:[]),
      ...(wire.solderBridgeStart?[wire.solderBridgeStart]:[])];
    for(const anchor of anchors){
      const address=anchor.boardId+':'+anchor.hole.column+':'+anchor.hole.row;
      const faces=terminalFaces.get(address)??new Set<string>();
      faces.add(wire.start.face);terminalFaces.set(address,faces);
    }
  }
  const levels=kept.length?peakLevel+1:0;
  const transitions=[...terminalFaces.values()].filter(set=>set.size>1).length;
  const stats={...candidate.stats,connected,unrouted:remaining.length,
    bends,length,sides,levels,transitions,peakLevel,raisedDistance,raisedSegments,heightChanges};
  const score=length+bends*2+transitions*8+Math.max(0,sides-1)*4;
  return {accepted:{
    ...candidate,id:candidate.id+'-safe-subset',
    signature:candidate.signature+'|safe:'+kept.map(w=>w.id).join(','),
    wires:kept,stats,
    score,
    unroutedNets:[...new Set(remaining.map(a=>a.netId))],
    rejectedWireCount:rejected.length,
  },rejected,originalWires};
}

/** Compatibility adapter: downstream clients only ever receive a safe route. */
export function acceptNativeCandidate(document:ProjectDocument,
  settings:RouteSettings,candidate:RouteCandidate,
  obstacles:readonly ComponentObstacle[]):RouteCandidate|null{
  return reviewNativeCandidate(document,settings,candidate,obstacles).accepted;
}

