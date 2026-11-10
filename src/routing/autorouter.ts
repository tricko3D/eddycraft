import type {ProjectDocument} from '../domain/document';
import {assemblyBoards} from '../domain/document';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import {electricalForProject,analyzeElectrical,
  type ElectricalGraph,type ElectricalAirwire} from '../domain/electrical';
import {anchorPoint} from '../wiring/engine/connections';
import {simplify,closestSegmentDistance} from '../wiring/engine/geometry';
import {validateBoardGeometry,validateComponentGeometry,validateConductorGeometry,
  validateWireProposal,type ComponentObstacle} from '../wiring/engine/collisions';
import type {WireAnchor,PhysicalWire} from '../wiring/model/wire';
import type {Vec3} from '../domain/geometry';

export type RouteSide = 'both'|'top'|'bottom';
export type RouteMetric = 'sides'|'levels'|'bends'|'transitions'|'congestion'|'length';
export type RouteWeights = Record<RouteMetric,number>;
export type RoutePreset = 'easy'|'flat'|'single'|'compact'|'custom';
export interface RouteSettings {
  preset:RoutePreset;
  weights:RouteWeights;
  side:RouteSide;
  maxLevels:number;
  maximumHeightMm:number;
  diameterMm:number;
  clearanceMm:number;
  alternatives:number;
  /** Search time in seconds, focused on completing and repairing candidates. */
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
export interface RouteGeneration {
  candidates:RouteCandidate[];
  reason?:string;
  missingContacts:string[];
  /** Stops searching after the bounded time budget; successful routes remain usable. */
  limited?:boolean;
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
export interface RouteCallbacks {
  onProgress?:(progress:RouteProgress)=>void;
  onCandidate?:(candidate:RouteCandidate)=>void;
  /** Worker search budget, separate from the per-path node exploration cap. */
  budgetMs?:number;
}

export const ROUTE_PRESETS:Record<Exclude<RoutePreset,'custom'>,RouteWeights>={
  easy:{sides:85,levels:80,bends:90,transitions:75,congestion:65,length:15},
  flat:{sides:40,levels:100,bends:80,transitions:50,congestion:65,length:25},
  single:{sides:100,levels:45,bends:65,transitions:100,congestion:60,length:15},
  compact:{sides:25,levels:35,bends:45,transitions:30,congestion:35,length:100},
};
export const DEFAULT_ROUTE_SETTINGS:RouteSettings={
  preset:'easy',weights:{...ROUTE_PRESETS.easy},side:'both',maxLevels:4,
  maximumHeightMm:8,diameterMm:.54,clearanceMm:.12,alternatives:5,
  budgetSeconds:90,deepSearch:false,
  scope:'all',selectedNet:null,
};

/** Cache identity is intentionally independent of wire editing. Revalidate each
 * proposal against the live conductors before preview or application. */
export function physicalRoutingKey(document:ProjectDocument):string {
  return JSON.stringify({
    // Keep alternatives from an older solver out of this iteration's cache.
    solverVersion:'p7-native-rust-flat-first-v2',
    id:document.id,boards:assemblyBoards(document),placements:document.placements,
    components:document.kicad?.components.map(c=>[c.id,c.pins,c.footprint]),
    footprints:document.kicad?.footprints,
  });
}
const near=(a:number,b:number)=>Math.abs(a-b)<1e-4;
const key=(n:number)=>Math.round(n*10000)/10000;
const equalHole=(a:WireAnchor,b:WireAnchor)=>
  a.boardId===b.boardId&&a.hole.column===b.hole.column&&a.hole.row===b.hole.row;
const lengthOf=(w:PhysicalWire)=>w.points.slice(1).reduce((n,p,i)=>
  n+Math.hypot(p[0]-w.points[i][0],p[1]-w.points[i][1],p[2]-w.points[i][2]),0);
const anchors=(w:PhysicalWire)=>[w.start,...(w.end.kind==='connected'?[w.end.anchor]:[])];
/** Count real through-hole transitions, including inherited candidate wires
 * during repair passes. A transition is one shared soldered hole with
 * conductors on both faces, not merely using two sides somewhere on the board. */
function countSideTransitions(wires:readonly PhysicalWire[]):number{
  const faces=new Map<string,Set<'top'|'bottom'>>();
  for(const wire of wires)for(const contact of anchors(wire)){
    const id=contact.boardId+':'+contact.hole.column+':'+contact.hole.row;
    const connected=faces.get(id)??new Set<'top'|'bottom'>();
    connected.add(wire.start.face);faces.set(id,connected);
  }
  return [...faces.values()].filter(value=>value.size>1).length;
}

function metrics(wires:readonly PhysicalWire[],connected:number,unrouted:number,
  transfers:number,existing:readonly PhysicalWire[]):RouteStatistics{
  const sides=new Set(wires.map(w=>w.start.face));
  // Height levels are counted independently on each face. A one-level
  // top/bottom construction has one elevation level, not two.
  const heightsBySide=new Map<'top'|'bottom',Set<number>>();
  for(const wire of wires){
    const heights=heightsBySide.get(wire.start.face)??new Set<number>();
    for(const point of wire.points.slice(1,-1))
      heights.add(Math.round(point[1]*10)/10);
    heightsBySide.set(wire.start.face,heights);
  }
  const levelCount=Math.max(0,...[...heightsBySide.values()].map(s=>s.size));
  let congestion=0;
  for(const w of wires)for(const other of existing){
    if(equalHole(w.start,other.start))continue;
    for(let i=1;i<w.points.length;i++)for(let j=1;j<other.points.length;j++){
      const separation=closestSegmentDistance(w.points[i-1],w.points[i],
        other.points[j-1],other.points[j]);
      if(separation<2)congestion+=Math.max(0,2-separation);
    }
  }
  return {sides:sides.size,levels:levelCount,bends:wires.reduce((v,w)=>
    v+Math.max(0,w.points.length-2),0),transitions:transfers,
    congestion, length:wires.reduce((v,w)=>v+lengthOf(w),0),connected,unrouted};
}
export function routingScore(stat:RouteStatistics,w:RouteWeights):number {
  // Construction effort is deliberately weighted more heavily than material.
  return w.sides*Math.max(0,stat.sides-1)*3+
    w.levels*Math.max(0,stat.levels-1)*1.7+
    w.bends*stat.bends*.48+
    w.transitions*stat.transitions*2.2+
    w.congestion*stat.congestion*.15+
    w.length*stat.length*.045+
    stat.unrouted*100000;
}

/** Every proposal is checked against the current document, not just the cached
 * geometry signature. Missing converted models may make obstacle checking less complete. */
export function candidateValid(document:ProjectDocument,candidate:RouteCandidate,
  obstacles:readonly ComponentObstacle[]=[]):boolean{
  if(candidate.wires.some(w=>document.wires.some(existing=>existing.id===w.id)))return false;
  const occupied=[...document.wires];
  for(const wire of candidate.wires){
    if(validateWireProposal(document,wire,occupied,obstacles).length)return false;
    occupied.push(wire);
  }
  return !analyzeElectrical({...document,wires:occupied}).faults.some(f=>f.code==='short');
}

interface SearchOptions {
  seed:number;settings:RouteSettings;obstacles:readonly ComponentObstacle[];
  occupied:readonly PhysicalWire[];
  fastOnly?:boolean;
  maxExpansions?:number;
  /** Called at intervals during A* so even a hard net reports progress. */
  onExpansion?:(expansions:number)=>boolean;
}
function axisValues(document:ProjectDocument,start:Vec3,end:Vec3):{xs:number[];zs:number[]} {
  // Preserve exact anchor coordinates. Rounding them to grid precision
  // would introduce tiny diagonal leads at arbitrarily positioned boards.
  const xs=new Set<number>([start[0],end[0]]);
  const zs=new Set<number>([start[2],end[2]]);
  const boards=assemblyBoards(document);
  const pitch=Math.min(...boards.map(b=>b.definition.pitchMm));
  const margin=Math.max(6*pitch,Math.hypot(start[0]-end[0],start[2]-end[2])*.4);
  const minX=Math.min(start[0],end[0])-margin,maxX=Math.max(start[0],end[0])+margin;
  const minZ=Math.min(start[2],end[2])-margin,maxZ=Math.max(start[2],end[2])+margin;
  // Outside-the-hole-array corridors are legal for insulated wire. Without
  // these extra coordinates an obstruction spanning all grid rows would make
  // the finite A* grid incorrectly report no possible route.
  xs.add(key(minX));xs.add(key(maxX));zs.add(key(minZ));zs.add(key(maxZ));
  for(const board of boards)for(let col=0;col<board.definition.columns;col++)
    for(let row=0;row<board.definition.rows;row++){
      const [x,,z]=boardHoleWorld(board,{column:col,row});
      if(x>=minX&&x<=maxX)xs.add(x);
      if(z>=minZ&&z<=maxZ)zs.add(z);
    }
  return {xs:[...xs].sort((a,b)=>a-b),zs:[...zs].sort((a,b)=>a-b)};
}
class MinQueue<T> {
  private data:{item:T;cost:number}[]=[];
  push(item:T,cost:number){
    const d=this.data;let i=d.length;d.push({item,cost});
    while(i){const p=(i-1)>>1;if(d[p].cost<=cost)break;d[i]=d[p];i=p;}
    d[i]={item,cost};
  }
  pop():T|undefined {
    const d=this.data;if(!d.length)return;
    const out=d[0].item,last=d.pop()!;
    if(d.length){let i=0;while(i*2+1<d.length){
      let j=i*2+1;if(j+1<d.length&&d[j+1].cost<d[j].cost)j++;
      if(d[j].cost>=last.cost)break;d[i]=d[j];i=j;
    }d[i]=last;}
    return out;
  }
  get length(){return this.data.length;}
}
interface Cell {x:number;z:number;level:number;direction:number}
const cellId=(v:Cell)=>[v.x,v.z,v.level,v.direction].join(':');
const directions:[[number,number,number,number],[number,number,number,number],
[number,number,number,number],[number,number,number,number],
[number,number,number,number],[number,number,number,number]]=[
  [1,0,0,0],[-1,0,0,0],[0,1,0,1],[0,-1,0,1],[0,0,1,2],[0,0,-1,2],
];
function searchFace(document:ProjectDocument,from:WireAnchor,to:WireAnchor,
  option:SearchOptions,id:string):PhysicalWire|null{
  const start=anchorPoint(document,from),end=anchorPoint(document,to);
  if(!start||!end||from.face!==to.face)return null;
  if(equalHole(from,to))return null;
  const {settings,occupied,obstacles,seed}=option;
  const board=assemblyBoards(document);
  const bottomThickness=Math.max(...board.map(b=>b.definition.thicknessMm));
  const sign=from.face==='top'?1:-1;
  const surface=sign===1?.06:-bottomThickness-.06;
  const step=Math.max(settings.diameterMm+settings.clearanceMm*2,.78);
  const levelY=(level:number)=>surface+sign*(step*(level+1));
  const minThickness=Math.min(...board.map(b=>b.definition.thicknessMm));
  const extraHeight=sign===-1?bottomThickness-minThickness:0;
  const levelCap=Math.floor((settings.maximumHeightMm-extraHeight)/step);
  if(levelCap<1)return null;
  const levels=Math.min(8,settings.maxLevels,levelCap);
  const {xs,zs}=axisValues(document,start,end);
  const sx=xs.indexOf(start[0]),sz=zs.indexOf(start[2]);
  const tx=xs.indexOf(end[0]),tz=zs.indexOf(end[2]);
  if(sx<0||sz<0||tx<0||tz<0)return null;
  const point=(v:Cell):Vec3=>[xs[v.x],levelY(v.level),zs[v.z]];
  // A fast two-bend or one-bend path handles ordinary perfboard connections
  // without exploring thousands of 3D cells.
  const simpleLevels=[...Array(levels).keys()];
  if(seed%3===2)simpleLevels.reverse();
  for(const level of new Set(simpleLevels)){
    const y=levelY(level);
    const startHigh:Vec3=[start[0],y,start[2]];
    const endHigh:Vec3=[end[0],y,end[2]];
    for(const corner of [
      [end[0],y,start[2]] as Vec3,
      [start[0],y,end[2]] as Vec3,
    ]){
      const wire:PhysicalWire={
        id,start:from,end:{kind:'connected',anchor:to},diameterMm:settings.diameterMm,
        points:simplify([start,startHigh,corner,endHigh,end]),
      };
      if(wire.points.length>=2&&
        !validateWireProposal(document,wire,occupied,obstacles).length)return wire;
    }
  }
  // Fast path tests ALL allowed height levels, so a failed direct route
  // is meaningful before committing to the expensive 3D maze search.
  if(option.fastOnly)return null;
  const first:Cell={x:sx,z:sz,level:seed%levels,direction:2};
  const scores=new Map<string,number>([[cellId(first),0]]);
  const previous=new Map<string,string>();
  const cells=new Map<string,Cell>([[cellId(first),first]]);
  const queue=new MinQueue<{id:string;cost:number}>();
  queue.push({id:cellId(first),cost:0},0);
  // Previously A* charged ~4.05 for a bend and ~5.6 for a level
  // transition, but only ~0.0125 per mm of travel. That made rising one
  // level equivalent to hundreds of millimetres of detour, so A* exhausted
  // its node budget instead of using a legitimate second/third layer.
  // Work in equivalent millimetres. Preferences nudge the geometry but
  // cannot make physical clearance transitions effectively impossible.
  const lengthWeight=1+settings.weights.length/200;
  const bendWeight=.6+settings.weights.bends/100*2.4;
  const elevationWeight=.3+settings.weights.levels/100*1.5;
  const heuristic=(v:Cell)=>(Math.abs(xs[v.x]-end[0])+
    Math.abs(zs[v.z]-end[2]))*lengthWeight;
  // Broad-phase AABBs avoid thousands of exact segment-distance checks
  // against wiring on the opposite side of a large perfboard.
  const occupiedBounds=occupied.map(wire=>{
    const min:[number,number,number]=[Infinity,Infinity,Infinity];
    const max:[number,number,number]=[-Infinity,-Infinity,-Infinity];
    for(const point of wire.points)for(const axis of [0,1,2] as const){
      min[axis]=Math.min(min[axis],point[axis]);
      max[axis]=Math.max(max[axis],point[axis]);
    }
    return {wire,min,max,pad:(wire.diameterMm+settings.diameterMm)/2+
      settings.clearanceMm+.03};
  });
  const intersectsBox=(a:Vec3,b:Vec3,min:Vec3,max:Vec3,pad:number)=>
    ([0,1,2] as const).every(axis=>
      Math.min(a[axis],b[axis])<=max[axis]+pad&&
      Math.max(a[axis],b[axis])>=min[axis]-pad);
  const edgeCache=new Map<string,boolean>();
  const edgeClear=(a:Vec3,b:Vec3)=>{
    const k=a.join(',')+'>'+b.join(',');
    if(edgeCache.has(k))return edgeCache.get(k)!;
    const test:PhysicalWire={id,diameterMm:settings.diameterMm,start:from,
      end:{kind:'open'},points:[a,b]};
    const intentional=(other:PhysicalWire,_i:number,j:number)=>{
      if(!near(a[0],b[0])||!near(a[2],b[2]))return false;
      if(!((near(a[0],start[0])&&near(a[2],start[2]))||
        (near(a[0],end[0])&&near(a[2],end[2]))))return false;
      const otherAnchor=anchors(other).some(anchor=>equalHole(anchor,from)||equalHole(anchor,to));
      return otherAnchor&&(j===0||(other.end.kind==='connected'&&j===other.points.length-2));
    };
    const nearbyWires=occupiedBounds.filter(entry=>
      intersectsBox(a,b,entry.min,entry.max,entry.pad)).map(entry=>entry.wire);
    const componentPad=settings.diameterMm/2+settings.clearanceMm+.03;
    const nearbyModels=obstacles.filter(item=>
      intersectsBox(a,b,item.min,item.max,componentPad));
    const valid=!validateBoardGeometry(document,test,settings.clearanceMm).length&&
      !validateComponentGeometry(test,nearbyModels,settings.clearanceMm).length&&
      !validateConductorGeometry(test,nearbyWires,settings.clearanceMm,intentional).length;
    edgeCache.set(k,valid);return valid;
  };
  const ordered=[...directions.slice(seed%4),...directions.slice(0,seed%4)];
  let expansions=0;
  while(queue.length&&expansions++<(option.maxExpansions??6000)){
    if(expansions%256===0&&option.onExpansion?.(256))return null;
    const current=queue.pop()!;
    const cost=scores.get(current.id);
    if(cost===undefined||current.cost>cost+heuristic(cells.get(current.id)!)+1e-6)continue;
    const here=cells.get(current.id)!;
    if(here.x===tx&&here.z===tz){
      const sequence:Vec3[]=[];let cursor:string|undefined=current.id;
      while(cursor){sequence.push(point(cells.get(cursor)!));cursor=previous.get(cursor);}
      sequence.reverse();
      const wire:PhysicalWire={
        id,start:from,end:{kind:'connected',anchor:to},diameterMm:settings.diameterMm,
        points:simplify([start,...sequence,end]),
      };
      if(wire.points.length>=2&&
        !validateWireProposal(document,wire,occupied,obstacles).length)return wire;
    }
    for(const [dx,dz,dl,axis] of ordered){
      const next:Cell={x:here.x+dx,z:here.z+dz,
        level:here.level+dl,direction:axis};
      if(next.x<0||next.x>=xs.length||next.z<0||next.z>=zs.length||
        next.level<0||next.level>=levels)continue;
      const a=point(here),b=point(next);
      if(!edgeClear(a,b))continue;
      const distance=Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
      const bend=here.direction!==axis?bendWeight:0;
      const height=axis===2?elevationWeight:0;
      const lengthCost=distance*lengthWeight;
      const seedBias=((next.x*17+next.z*7+seed*11)%13)*.00002;
      const nextCost=cost+lengthCost+bend+height+seedBias;
      const nid=cellId(next);
      if(nextCost>=(scores.get(nid)??Infinity)-1e-8)continue;
      scores.set(nid,nextCost);previous.set(nid,current.id);cells.set(nid,next);
      queue.push({id:nid,cost:nextCost+heuristic(next)},nextCost+heuristic(next));
    }
  }
  return null;
}
function transferAnchors(document:ProjectDocument,from:WireAnchor,
  to:WireAnchor,seed:number,diameterMm:number):WireAnchor[]{
  const boards=assemblyBoards(document);
  const target=anchorPoint(document,to),source=anchorPoint(document,from);
  if(!target||!source)return [];
  const choices:{anchor:WireAnchor;dist:number}[]=[];
  for(const board of boards)for(let row=0;row<board.definition.rows;row++)
    for(let column=0;column<board.definition.columns;column++){
      if(board.definition.holeRadiusMm*2<diameterMm+.04)continue;
      const [x,,z]=boardHoleWorld(board,{row,column});
      const distance=Math.hypot(source[0]-x,source[2]-z)+
        Math.hypot(target[0]-x,target[2]-z);
      choices.push({anchor:{boardId:board.id,hole:{row,column},face:from.face},dist:distance});
    }
  choices.sort((a,b)=>a.dist-b.dist);
  if(!choices.length)return [];
  const nearest=choices.slice(0,8).map(x=>x.anchor);
  const offset=(seed*3)%nearest.length;
  return [...nearest.slice(offset),...nearest.slice(0,offset)];
}

function routePair(document:ProjectDocument,from:WireAnchor,to:WireAnchor,
  opts:SearchOptions,baseId:string):{wires:PhysicalWire[];transfers:number}|null{
  if(equalHole(from,to))return {wires:[],transfers:0};
  const allowed:('top'|'bottom')[]=opts.settings.side==='both'
    ?['top','bottom']:[opts.settings.side];
  const ordered=opts.seed%2?[...allowed].reverse():allowed;
  const viaRoute=()=>{
    if(allowed.length<2)return null;
    // Two independent conductors solder into a common drilled hole.
    // This is a buildable, explicit side transition, not substrate tunnelling.
    for(const via of transferAnchors(document,from,to,opts.seed,opts.settings.diameterMm).slice(0,5)){
      const otherFace:WireAnchor={...via,face:via.face==='top'?'bottom':'top'};
      const first=searchFace(document,{...from,face:via.face},via,opts,baseId+'-a');
      if(!first)continue;
      const second=searchFace(document,otherFace,
        {...to,face:otherFace.face},{...opts,occupied:[...opts.occupied,first]},baseId+'-b');
      if(second)return {wires:[first,second],transfers:1};
    }
    return null;
  };
  // Explicitly explore a two-sided construction strategy, even when a
  // same-face solution exists. Preferences rank the alternatives afterward.
  if(!opts.fastOnly&&opts.seed%4===2&&opts.settings.weights.sides<=60){
    const candidate=viaRoute();
    if(candidate)return candidate;
  }
  for(const face of ordered){
    const a={...from,face},b={...to,face};
    const direct=searchFace(document,a,b,opts,baseId+'-'+face);
    if(direct)return {wires:[direct],transfers:0};
  }
  return opts.fastOnly?null:viaRoute();
}
function stableRouteHash(value:string):string {
  let hash=2166136261;
  for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619);
  return (hash>>>0).toString(36);
}
function routeSignature(wires:readonly PhysicalWire[]):string {
  return wires.map(w=>w.start.face+':'+w.start.boardId+':'+
    w.points.map(p=>p.map(v=>key(v)).join(',')).join(';')).sort().join('|');
}

interface PhysicalPair {from:WireAnchor;to:WireAnchor;length:number;load:number}
const holeId=(a:WireAnchor)=>a.boardId+':'+a.hole.column+':'+a.hole.row;
function anchorPairsForLink(document:ProjectDocument,graph:ElectricalGraph,
  air:ElectricalAirwire,seed:number):PhysicalPair[]{
  const firstRoot=graph.groups[air.fromPinId];
  const secondRoot=graph.groups[air.toPinId];
  if(!firstRoot||!secondRoot||firstRoot===secondRoot)return [];
  const connectedLoad=new Map<string,number>();
  for(const wire of document.wires)for(const contact of anchors(wire)){
    const id=holeId(contact);
    connectedLoad.set(id,(connectedLoad.get(id)??0)+1);
  }
  const contacts=(root:string):WireAnchor[]=>{
    const unique=new Map<string,WireAnchor>();
    const add=(anchor:WireAnchor)=>{
      const id=holeId(anchor);
      if(!unique.has(id))unique.set(id,{...anchor,face:'bottom'});
    };
    for(const pin of graph.pins)if(pin.hole&&graph.groups[pin.id]===root)
      add({boardId:pin.boardId,hole:pin.hole,face:'bottom'});
    // Existing wires create new legitimate connection points on this net.
    // A multi-terminal net may join ANY connected endpoint, rather than
    // repeatedly fanning everything out from its first component pad.
    for(const wire of document.wires)
      if(graph.groups['wire:'+wire.id]===root)
        for(const contact of anchors(wire))add(contact);
    return [...unique.values()];
  };
  const source=contacts(firstRoot),target=contacts(secondRoot);
  const pairs:PhysicalPair[]=[];
  for(const from of source)for(const to of target){
    if(equalHole(from,to))continue;
    const a=anchorPoint(document,from),b=anchorPoint(document,to);
    if(!a||!b)continue;
    pairs.push({from,to,length:Math.abs(a[0]-b[0])+Math.abs(a[2]-b[2]),
      load:(connectedLoad.get(holeId(from))??0)+(connectedLoad.get(holeId(to))??0)});
  }
  // The shortest pair isn't necessarily buildable: a pin at the centre of a
  // crowded header might be far harder than another point on the SAME net.
  pairs.sort((a,b)=>(a.length+a.load*3)-(b.length+b.load*3)||
    holeId(a.from).localeCompare(holeId(b.from))||
    holeId(a.to).localeCompare(holeId(b.to)));
  if(seed%3===1&&pairs.length>3){
    // Rotate a few equivalent endpoints during later rip-up passes.
    const prefix=pairs.slice(0,Math.min(6,pairs.length));
    const offset=seed%prefix.length;
    return [...prefix.slice(offset),...prefix.slice(0,offset),
      ...pairs.slice(prefix.length)];
  }
  return pairs;
}
function linkPriority(air:ElectricalAirwire,graph:ElectricalGraph,
  selected:string|null,seed:number):number{
  const crowded=(point:Vec3)=>graph.pins.reduce((count,pin)=>{
    const distance=Math.hypot(point[0]-pin.point[0],point[2]-pin.point[2]);
    return count+(distance<7?1:0);
  },0);
  const length=Math.hypot(air.from[0]-air.to[0],air.from[2]-air.to[2]);
  const density=crowded(air.from)+crowded(air.to);
  const priority=seed%3===0?density*4+length*.05:
    seed%3===1?length*.4+density:100-length*.3+density;
  return priority+(air.netId===selected?100000:0);
}
interface RoutingPlan {wires:PhysicalWire[];transfers:number;remaining:number}
function runRoutingPass(document:ProjectDocument,settings:RouteSettings,
  obstacles:readonly ComponentObstacle[],seed:number,
  initialWires:readonly PhysicalWire[],focusedNet:string|null,
  deadline:number,onProgress:(link:number,count:number,net:string|null,nodes:number)=>void,
):RoutingPlan{
  const added:PhysicalWire[]=[...initialWires];
  let transfers=0,expandedNodes=0;
  const selected=(a:ElectricalAirwire)=>settings.scope==='all'||
    a.netId===settings.selectedNet;
  const current=()=>({...document,wires:[...document.wires,...added]});
  const routeSweep=(fastOnly:boolean)=>{
    const failed=new Set<string>();
    const maxSuccess=180;
    let successCount=0;
    while(Date.now()<deadline&&successCount<maxSuccess){
      const work=current();
      const graph=analyzeElectrical(work);
      const remaining=graph.airwires.filter(selected);
      if(!remaining.length)return;
      remaining.sort((a,b)=>linkPriority(b,graph,focusedNet,seed)-
        linkPriority(a,graph,focusedNet,seed)||
        a.netId.localeCompare(b.netId)||a.id.localeCompare(b.id));
      let progressed=false;
      for(const [index,air] of remaining.entries()){
        if(Date.now()>=deadline)return;
        if(failed.has(air.id))continue;
        onProgress(index+1,remaining.length,air.netId,expandedNodes);
        const pairs=anchorPairsForLink(work,graph,air,seed+successCount);
        const maxPairs=fastOnly?Math.min(pairs.length,12):Math.min(pairs.length,3);
        // A single impossible header connection must not monopolize the
        // entire routing pass while other nets could still be connected.
        const linkBudget=fastOnly?250:
          Math.max(200,Math.min(850,
            Math.floor((deadline-Date.now())/Math.max(1,remaining.length-index))));
        const linkDeadline=Math.min(deadline,Date.now()+linkBudget);
        for(let pi=0;pi<maxPairs;pi++){
          if(Date.now()>=linkDeadline)break;
          const pair=pairs[pi];
          const candidate=routePair(document,pair.from,pair.to,{
            seed:seed+successCount+pi,
            settings,obstacles,fastOnly,
            maxExpansions:6000,
            occupied:[...document.wires,...added],
            onExpansion:count=>{
              expandedNodes+=count;
              return Date.now()>=linkDeadline;
            },
          },'auto-'+seed+'-'+added.length+'-'+pi);
          if(!candidate||!candidate.wires.length)continue;
          // Route generation and final Apply share exactly the same physical
          // collision contract. No synthetic connections are inserted.
          const existing=[...document.wires,...added];
          if(candidate.wires.some(wire=>{
            const faults=validateWireProposal(document,wire,existing,obstacles);
            if(faults.length)return true;
            existing.push(wire);return false;
          }))continue;
          added.push(...candidate.wires);
          transfers+=candidate.transfers;
          progressed=true;
          successCount++;
          // Refresh the electrical graph before choosing the next connection.
          // This prevents routing redundant MST airwires and enables reusing
          // a net's newly connected drilled holes as endpoints.
          break;
        }
        if(progressed)break;
        failed.add(air.id);
      }
      if(!progressed)return;
    }
  };
  routeSweep(true);
  if(Date.now()<deadline)routeSweep(false);
  const graph=analyzeElectrical(current());
  return {wires:added,transfers,remaining:graph.airwires.filter(selected).length};
}
/** Route completion is the primary objective. We first connect what is
 * reachable, then regenerate the network with previously blocked nets promoted,
 * and periodically rip up only generated conductors near a remaining airwire.
 * Manual conductors are NEVER removed. The scoring preferences rank physical
 * alternatives only after completeness has been evaluated. */
export function generateRoutingAlternatives(document:ProjectDocument,
  settings:RouteSettings,obstacles:readonly ComponentObstacle[]=[],
  callbacks:RouteCallbacks={}):RouteGeneration{
  const started=Date.now();
  const budgetMs=Math.max(500,Math.min(600000,
    callbacks.budgetMs??(settings.budgetSeconds??90)*1000));
  const deadline=started+budgetMs;
  const limit=Math.max(1,Math.min(10,settings.alternatives));
  const attempts=Math.max(7,limit*3);
  let expandedNodes=0;
  let completedAttempts=0,currentLink=0,totalLinks=0,candidatesFound=0;
  let netId:string|null=null;
  let phase:RouteProgress['phase']='preparing';
  let lastReport=0;
  const report=(force=false)=>{
    const now=Date.now();
    if(!force&&now-lastReport<140)return;
    lastReport=now;
    callbacks.onProgress?.({
      phase,completedAttempts,totalAttempts:attempts,currentLink,totalLinks,
      netId,candidatesFound,expandedNodes,elapsedMs:now-started,budgetMs,
    });
  };
  report(true);
  const initial=electricalForProject(document);
  const selected=(a:ElectricalAirwire)=>settings.scope==='all'||
    a.netId===settings.selectedNet;
  const requested=initial.airwires.filter(selected);
  const pins=new Map(initial.pins.map(pin=>[pin.id,pin]));
  const missingContacts=[...new Set(requested.filter(a=>
    !pins.get(a.fromPinId)?.hole||!pins.get(a.toPinId)?.hole)
    .map(a=>a.netId))];
  totalLinks=requested.length;
  if(!requested.length)return {candidates:[],missingContacts:[],
    reason:'No disconnected physical nets in the selected scope.'};
  if(requested.every(a=>!pins.get(a.fromPinId)?.hole||
      !pins.get(a.toPinId)?.hole))return {candidates:[],missingContacts,
    reason:'Pins require placed, compatible through-hole attachments before routing.'};
  const candidates:RouteCandidate[]=[];
  const seen=new Set<string>();
  let best:RouteCandidate|null=null;
  let focusNet:string|null=null;
  let limited=false;
  const makeCandidate=(wires:PhysicalWire[],transfers:number,seed:number)=>{
    if(!wires.length)return null;
    const graph=analyzeElectrical({...document,wires:[...document.wires,...wires]});
    const remaining=graph.airwires.filter(selected);
    const signature=routeSignature(wires);
    const stats=metrics(wires,
      Math.max(0,requested.length-remaining.length),remaining.length,
      Math.max(transfers,countSideTransitions(wires)),document.wires);
    const candidate:RouteCandidate={
      id:'solution-'+seed+'-'+stableRouteHash(signature),
      wires,stats,score:routingScore(stats,settings.weights),
      unroutedNets:[...new Set(remaining.map(a=>a.netId))],signature,
    };
    return candidate;
  };
  for(let seed=0;seed<attempts;seed++){
    const timeLeft=deadline-Date.now();
    if(timeLeft<=0){limited=true;break;}
    phase='searching';
    const perPassBudget=Math.max(600,Math.min(6500,
      Math.floor(timeLeft/(seed===0?3:2))));
    const passDeadline=Math.min(deadline,Date.now()+perPassBudget);
    let starting:PhysicalWire[]=[];
    // Rip-up trials are deliberately limited to GENERATED wires. Target a
    // high-congestion region along an unresolved net, preserving all other
    // routes, then rejoin whatever that removal disconnected.
    if(seed>=2&&seed%3===2&&best&&best.stats.unrouted>0){
      const graph=analyzeElectrical({
        ...document,wires:[...document.wires,...best.wires],
      });
      const unresolved=graph.airwires.filter(selected);
      const preferred=unresolved.find(a=>a.netId===focusNet)??unresolved[0];
      if(preferred&&best.wires.length>=2){
        const distanceToRoute=(wire:PhysicalWire)=>
          Math.min(...wire.points.slice(1).map((p,i)=>
            closestSegmentDistance(preferred.from,preferred.to,
              wire.points[i],p)));
        const victims=[...best.wires].sort((a,b)=>
          distanceToRoute(a)-distanceToRoute(b)).slice(0,1+seed%2);
        const victimIds=new Set(victims.map(w=>w.id));
        starting=best.wires.filter(w=>!victimIds.has(w.id));
      }
    }
    let lastNodes=0;
    // Search two practical elevations first, expanding to the user-set
    // maximum only every third pass if the simpler construction cannot
    // connect everything. This is a search priority, not a hard constraint.
    const passSettings:RouteSettings=seed%3===2?settings:
      {...settings,maxLevels:Math.min(settings.maxLevels,2)};
    const pass=runRoutingPass(document,passSettings,obstacles,seed,starting,
      focusNet,passDeadline,(link,count,net,nodes)=>{
        currentLink=link;totalLinks=count;netId=net;
        expandedNodes+=Math.max(0,nodes-lastNodes);lastNodes=nodes;
        report();
      });
    completedAttempts++;
    phase='validating';
    currentLink=totalLinks;netId=null;
    report(true);
    const candidate=makeCandidate(pass.wires,pass.transfers,seed);
    if(candidate&&candidateValid(document,candidate,obstacles)){
      if(!seen.has(candidate.signature)){
        seen.add(candidate.signature);
        candidatesFound++;
        candidates.push(candidate);
        callbacks.onCandidate?.(candidate);
      }
      if(!best||candidate.stats.unrouted<best.stats.unrouted||
        (candidate.stats.unrouted===best.stats.unrouted&&
          candidate.score<best.score))best=candidate;
    }
    // The next full pass prioritizes one of the currently unresolved nets,
    // forcing a different global ordering rather than repeating greedy A*.
    if(best?.unroutedNets.length)
      focusNet=best.unroutedNets[seed%best.unroutedNets.length];
    else focusNet=null;
    phase='searching';
    report(true);
    // Don't stop merely because five different PARTIAL candidates exist.
    // The circuit is solved only when all required physical links connect.
    if(candidates.filter(item=>item.stats.unrouted===0).length>=limit)break;
  }
  if(Date.now()>=deadline)limited=true;
  candidates.sort((a,b)=>a.stats.unrouted-b.stats.unrouted||a.score-b.score);
  report(true);
  return {
    candidates:candidates.slice(0,limit),missingContacts,limited,
    reason:limited
      ?candidates.length
        ?'Search budget reached. Showing the physically valid alternatives found.'
        :'Search budget reached without a valid route. Try a selected net or simpler constraints.'
      :candidates.length&&candidates[0].stats.unrouted>0
        ?'Physical routes remain unresolved. Review the diagnostic report for blocked nets.'
        :candidates.length?undefined:'No physically valid routing solution was found.',
  };
}
