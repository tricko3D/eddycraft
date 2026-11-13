import {electricalForProject} from '../../domain/electrical';
import type {PhysicalWire} from '../model/wire';
import {assemblyBoards,type BoardInstance,type ProjectDocument} from '../../domain/document';
import {boardPhysicalSize} from '../../domain/board-assembly';
import {worldToBoardXZ,drilledHoleAtLocalXZ,boardHoleWorld} from '../../domain/geometry/board-frames';
import type {Vec3} from '../../domain/geometry';
import {closestSegmentDistance,equal,orthogonal,onSegment,EPS} from './geometry';

export interface RouteCollision {
  code:'degenerate'|'diagonal'|'self-contact'|'other-wire'|'substrate'|'component'|'joint-capacity'|'bare-pin-contact';
  index:number;
  otherWireId?:string;
  componentId?:string;
}
/** Solder bridges occupy the pad plane, not a cylindrical wire level.
 * They retain lateral width and still collide with conductors at that plane. */
export function separatedAboveBridge(a:Vec3,b:Vec3,aRadius:number,aBridge:boolean,
  c:Vec3,d:Vec3,bRadius:number,bBridge:boolean,clearance:number):boolean {
  if(!aBridge&&!bBridge)return false;
  const gap=Math.max(Math.min(a[1],b[1])-Math.max(c[1],d[1]),
    Math.min(c[1],d[1])-Math.max(a[1],b[1]));
  return gap>EPS&&gap>=(aBridge?0:aRadius)+(bBridge?0:bRadius)+clearance-EPS;
}
/** Pure conductor clearance. Intended electrical contacts are represented
 * explicitly elsewhere, not inferred from crossed cylinders. */
export function validateConductorGeometry(
  wire:PhysicalWire,
  otherWires:readonly PhysicalWire[],
  clearanceMm=.1,
  isIntentionalContact?:(
    otherWire:PhysicalWire,index:number,otherIndex:number,
  )=>boolean,
):RouteCollision[] {
  const errors:RouteCollision[]=[];
  const points=wire.points;
  for(let i=0;i<points.length-1;i++){
    const a=points[i],b=points[i+1];
    if(equal(a,b)){errors.push({code:'degenerate',index:i});continue;}
    if(!orthogonal(a,b)){errors.push({code:'diagonal',index:i});continue;}
    if(i>0){
      const before=points[i-1];
      const axis=[0,1,2].find(k=>Math.abs(a[k]-b[k])>EPS)!;
      if(before&&[0,1,2].every(k=>k===axis||Math.abs(a[k]-before[k])<EPS)&&
        (a[axis]-before[axis])*(b[axis]-a[axis]) < -EPS){
        errors.push({code:'self-contact',index:i});
        continue;
      }
    }
    for(let j=0;j<i-1;j++){
      if(!orthogonal(points[j],points[j+1]))continue;
      const dist=closestSegmentDistance(a,b,points[j],points[j+1]);
      if(dist<wire.diameterMm+clearanceMm-EPS)
        errors.push({code:'self-contact',index:i});
    }
    for(const other of otherWires){
      if(other.id===wire.id)continue;
      for(let j=0;j<other.points.length-1;j++){
        if(separatedAboveBridge(a,b,wire.diameterMm/2,
          Boolean(wire.solderBridgeStart&&i===points.length-2),
          other.points[j],other.points[j+1],other.diameterMm/2,
          Boolean(other.solderBridgeStart&&j===other.points.length-2),clearanceMm))continue;
        if(closestSegmentDistance(a,b,other.points[j],other.points[j+1])<
          (wire.diameterMm+other.diameterMm)/2+clearanceMm-EPS &&
          !isIntentionalContact?.(other,i,j)){
          errors.push({code:'other-wire',index:i,otherWireId:other.id});
          break;
        }
      }
    }
  }
  return errors;
}

/** Clip an axis-aligned conductor against the solid substrate's expanded
 * three-dimensional envelope, after transforming to each board frame.
 * Valid vertical drilled-hole entries are the sole allowed penetration.
 */
function intersectsBoardSolid(a:Vec3,b:Vec3,board:BoardInstance,radius:number):boolean {
  const [ax,az]=worldToBoardXZ(board,a[0],a[2]);
  const [bx,bz]=worldToBoardXZ(board,b[0],b[2]);
  const [width,depth]=boardPhysicalSize(board.definition);
  let low=0,high=1;
  const clip=(x0:number,x1:number,min:number,max:number):boolean=>{
    const d=x1-x0;
    if(Math.abs(d)<EPS)return x0>=min&&x0<=max;
    const t0=(min-x0)/d,t1=(max-x0)/d;
    low=Math.max(low,Math.min(t0,t1));
    high=Math.min(high,Math.max(t0,t1));
    return low<=high;
  };
  return clip(ax,bx,-width/2-radius,width/2+radius)&&
    clip(az,bz,-depth/2-radius,depth/2+radius)&&
    clip(a[1],b[1],-board.definition.thicknessMm-radius,radius);
}
/** A solder bridge spans only one N/S/E/W pitch on the same board face. */
function validBridge(project:ProjectDocument,wire:PhysicalWire):boolean {
  const from=wire.solderBridgeStart;
  if(!from||wire.end.kind!=='connected')return !from;
  const to=wire.end.anchor;
  if(from.boardId!==to.boardId||from.face!==to.face ||
    Math.abs(from.hole.column-to.hole.column)+
    Math.abs(from.hole.row-to.hole.row)!==1)return false;
  const board=assemblyBoards(project).find(item=>item.id===from.boardId);
  if(!board||wire.points.length<2)return false;
  const a=boardHoleWorld(board,from.hole),b=boardHoleWorld(board,to.hole);
  const level=from.face==='top'?.06:-board.definition.thicknessMm-.06;
  const p=wire.points[wire.points.length-2],q=wire.points[wire.points.length-1];
  return Math.hypot(p[0]-a[0],p[1]-level,p[2]-a[2])<EPS &&
    Math.hypot(q[0]-b[0],q[1]-level,q[2]-b[2])<EPS;
}
function sameHole(a:PhysicalWire['start'],b:PhysicalWire['start']):boolean {
  return a.boardId===b.boardId&&a.hole.row===b.hole.row&&
    a.hole.column===b.hole.column;
}
function approach(wire:PhysicalWire,at:PhysicalWire['start']):string|null {
  const start=sameHole(wire.start,at);
  const end=wire.end.kind==='connected'&&sameHole(wire.end.anchor,at);
  if(!start&&!end)return null;
  const points=start?wire.points:[...wire.points].reverse();
  for(let i=1;i<points.length;i++){
    const dx=points[i][0]-points[i-1][0],dz=points[i][2]-points[i-1][2];
    if(Math.abs(dx)>EPS&&Math.abs(dz)>EPS)return null;
    if(Math.abs(dx)>EPS)return dx>0?'east':'west';
    if(Math.abs(dz)>EPS)return dz>0?'south':'north';
  }
  return null;
}
export function validateBoardGeometry(
  project:ProjectDocument,
  wire:PhysicalWire,
  clearanceMm=.08,
):RouteCollision[] {
  const errors:RouteCollision[]=[];
  const r=wire.diameterMm/2+clearanceMm;
  const owner=assemblyBoards(project).find(b=>b.id===wire.start.boardId);
  const bridgeValid=validBridge(project,wire);
  if(wire.solderBridgeStart&&!bridgeValid)return [{code:'substrate',index:0}];
  // This V2 route is on one face of the board. A drilled hole can terminate
  // a lead but must never be an unrestricted tunnel to the opposite face.
  // The check is independent of whether the crossing happens to coincide
  // with the hole lattice.
  if(owner){
    const surface=wire.start.face==='top'?.06:
      -owner.definition.thicknessMm-.06;
    const crossBoard=wire.end.kind==='connected'&&
      wire.end.anchor.boardId!==wire.start.boardId;
    if(wire.points.some((p,index)=>{
      // The final terminal belongs to the other board, which may have
      // a different physical thickness and therefore a different surface.
      if(crossBoard&&index===wire.points.length-1)return false;
      return wire.start.face==='top'?p[1]<surface-EPS:p[1]>surface+EPS;
    })) errors.push({code:'substrate',index:0});
  }
  for(let i=0;i<wire.points.length-1;i++){
    const a=wire.points[i],b=wire.points[i+1];
    for(const board of assemblyBoards(project)){
      if(bridgeValid&&wire.solderBridgeStart&&
        board.id===wire.solderBridgeStart.boardId&&i===wire.points.length-2)
        continue;
      if(!intersectsBoardSolid(a,b,board,r))continue;
      if(Math.hypot(b[0]-a[0],b[2]-a[2])>EPS){
        errors.push({code:'substrate',index:i});continue;
      }
      const [x,z]=worldToBoardXZ(board,a[0],a[2]);
      const hole=drilledHoleAtLocalXZ(board.definition,x,z);
      if(!hole){
        errors.push({code:'substrate',index:i});continue;
      }
      const [hx,,hz]=boardHoleWorld(board,hole);
      if(Math.hypot(hx-a[0],hz-a[2])>EPS ||
        wire.diameterMm>board.definition.holeRadiusMm*2-.04)
        errors.push({code:'substrate',index:i});
    }
  }
  return errors;
}
/** Geometry-neutral envelopes obtained from loaded 3D model parts.
 * Three.js stays outside the pure wire engine. Distances are millimetres.
 */
export interface ComponentObstacle {
  componentId:string;
  min:Vec3;
  max:Vec3;
}
export function segmentEnvelopeRange(
  a:Vec3,b:Vec3,obstacle:ComponentObstacle,radius:number,flat=false,
):[number,number]|null {
  let t0=0,t1=1;
  for(let i=0;i<3;i++){
    const padding=flat&&i===1?0:radius;
    const min=obstacle.min[i]-padding,max=obstacle.max[i]+padding;
    const d=b[i]-a[i];
    if(Math.abs(d)<EPS){
      if(a[i]<min||a[i]>max)return null;
      continue;
    }
    const near=Math.min((min-a[i])/d,(max-a[i])/d);
    const far=Math.max((min-a[i])/d,(max-a[i])/d);
    t0=Math.max(t0,near);
    t1=Math.min(t1,far);
    if(t0>t1)return null;
  }
  return [t0,t1];
}
export function validateComponentGeometry(
  wire:PhysicalWire,obstacles:readonly ComponentObstacle[],
  clearanceMm=.08,
):RouteCollision[] {
  const faults:RouteCollision[]=[];
  const radius=wire.diameterMm/2+clearanceMm;
  for(let index=0;index<wire.points.length-1;index++){
    const a=wire.points[index],b=wire.points[index+1];
    // Only the solder collar at a real endpoint is exempt. A long lead
    // travelling through a loaded 3D body still collides beyond that collar.
    const vertical=Math.hypot(b[0]-a[0],b[2]-a[2])<EPS;
    const firstLead=vertical&&index===0;
    const lastLead=vertical&&wire.end.kind==='connected'&&
      index===wire.points.length-2;
    let from=a,to=b;
    if(firstLead||lastLead){
      const length=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
      const collarMm=wire.diameterMm+2*clearanceMm;
      if(length<=collarMm)continue;
      const ratio=collarMm/length;
      if(firstLead)from=[
        a[0]+ratio*(b[0]-a[0]),a[1]+ratio*(b[1]-a[1]),
        a[2]+ratio*(b[2]-a[2]),
      ];
      if(lastLead)to=[
        b[0]-ratio*(b[0]-a[0]),b[1]-ratio*(b[1]-a[1]),
        b[2]-ratio*(b[2]-a[2]),
      ];
    }
    for(const obstacle of obstacles){
      if(segmentEnvelopeRange(from,to,obstacle,radius,
        Boolean(wire.solderBridgeStart&&index===wire.points.length-2))){
        faults.push({code:'component',index,componentId:obstacle.componentId});
        break;
      }
    }
  }
  return faults;
}
/** A contact is permitted only when it is a declared solder location.
 * Two independently anchored wires may share the same soldered board hole;
 * crossing cylinders on different axes require an explicit wire-wire joint.
 * Other accidental intersections remain physical collisions.
 */
function sameAnchor(a:PhysicalWire,b:PhysicalWire):boolean {
  const anchors=(wire:PhysicalWire)=>[
    wire.start,...(wire.end.kind==='connected'?[wire.end.anchor]:[]),
  ];
  return anchors(a).some(x=>anchors(b).some(y=>
    x.boardId===y.boardId&&x.hole.row===y.hole.row&&
    x.hole.column===y.hole.column));
}
function sharedEndSegment(wire:PhysicalWire,index:number):boolean {
  return index===0 || (wire.end.kind==='connected'&&index===wire.points.length-2);
}
function axisOf(from:Vec3,to:Vec3):number {
  return [0,1,2].findIndex(k=>Math.abs(from[k]-to[k])>EPS);
}
/** Check the physical terminal point, not just the declared hole ID.
 * This also prevents disconnected obstacle fixtures from consuming a pad's
 * solder-joint capacity merely because they retain a stale anchor. */
function occupiesAnchor(project:ProjectDocument,wire:PhysicalWire,
  anchor:PhysicalWire['start']):boolean {
  const board=assemblyBoards(project).find(item=>item.id===anchor.boardId);
  if(!board)return false;
  const [x,,z]=boardHoleWorld(board,anchor.hole);
  const y=anchor.face==='top'?.06:-board.definition.thicknessMm-.06;
  const located=(point:Vec3|undefined)=>!!point&&
    Math.hypot(point[0]-x,point[1]-y,point[2]-z)<.04;
  return (sameHole(wire.start,anchor)&&wire.start.face===anchor.face&&
      located(wire.points[0]))||
    (wire.end.kind==='connected'&&sameHole(wire.end.anchor,anchor)&&
      wire.end.anchor.face===anchor.face&&located(wire.points.at(-1)));
}
export function validateWireProposal(
  project:ProjectDocument,wire:PhysicalWire,others:readonly PhysicalWire[],
  obstacles:readonly ComponentObstacle[]=[],
):RouteCollision[] {
  const capacityFaults:RouteCollision[]=[];
  const incoming=[wire.start,...(wire.end.kind==='connected'?[wire.end.anchor]:[])];
  for(const anchor of incoming){
    const arrivals=others.filter(other=>other.id!==wire.id&&occupiesAnchor(project,other,anchor));
    if(!arrivals.length)continue;
    const direction=approach(wire,anchor);
    const directions=arrivals.map(other=>approach(other,anchor));
    if(!direction||directions.includes(direction)||arrivals.length>=4)
      capacityFaults.push({code:'joint-capacity',index:0});
  }
  const allow=(other:PhysicalWire,i:number,j:number):boolean=>{
    const a=wire.points[i],b=wire.points[i+1];
    const c=other.points[j],d=other.points[j+1];
    // Different cardinal solder bridges may meet at their shared centre pad.
    // The approach-capacity check below forbids duplicate directions.
    if(wire.solderBridgeStart&&other.solderBridgeStart&&
      i===wire.points.length-2&&j===other.points.length-2&&
      sameAnchor(wire,other)){
      const shared=[a,b].find(p=>[c,d].some(q=>
        Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2])<EPS));
      if(shared){
        const directions=[wire.start,...(wire.end.kind==='connected'?[wire.end.anchor]:[])]
          .filter(anchor=>[other.start,...(other.end.kind==='connected'?
            [other.end.anchor]:[])].some(site=>sameHole(anchor,site)));
        if(directions.some(anchor=>approach(wire,anchor)!==approach(other,anchor)))
          return true;
      }
    }
    if(wire.solderBridgeStart&&i===wire.points.length-2&&
      axisOf(a,b)!==1&&axisOf(c,d)===1&&sharedEndSegment(other,j)){
      const sites=[wire.solderBridgeStart,wire.end.kind==='connected'?
        wire.end.anchor:wire.start];
      if([other.start,...(other.end.kind==='connected'?[other.end.anchor]:[])]
        .some(anchor=>sites.some(site=>sameHole(anchor,site))&&
          [a,b].some(p=>Math.hypot(p[0]-c[0],p[2]-c[2])<EPS)))
        return true;
    }
    // Cardinal wires can converge within the solder-pad collar.
    // Duplicate approaches and >4 wires are rejected by capacityFaults.
    const sharedSites=[
      wire.start,...(wire.end.kind==='connected'?[wire.end.anchor]:[]),
    ].filter(site=>[
      other.start,...(other.end.kind==='connected'?[other.end.anchor]:[]),
    ].some(otherSite=>sameHole(site,otherSite)));
    for(const site of sharedSites){
      const board=assemblyBoards(project).find(item=>item.id===site.boardId);
      if(!board)continue;
      const [x,,z]=boardHoleWorld(board,site.hole);
      const surface=site.face==='top'?.06:-board.definition.thicknessMm-.06;
      const close=(p:Vec3)=>Math.abs(p[0]-x)<EPS&&Math.abs(p[2]-z)<EPS&&
        Math.abs(p[1]-surface)<2.5;
      if([a,b].some(close)&&[c,d].some(close)&&
        approach(wire,site)!==approach(other,site))return true;
    }
    if(sameAnchor(wire,other)&&sharedEndSegment(wire,i)&&
      sharedEndSegment(other,j) &&
      axisOf(a,b)===1&&axisOf(c,d)===1)return true;
    if(axisOf(a,b)===axisOf(c,d))return false;
    return (project.junctions??[]).some(junction=>
      junction.kind==='solderedTap' &&
      junction.wireIds.includes(wire.id)&&junction.wireIds.includes(other.id)&&
      onSegment(junction.pointMm,a,b,.08) &&
      onSegment(junction.pointMm,c,d,.08));
  };
  const bareFaults:RouteCollision[]=[];
  if(wire.construction==='bareWire'&&!wire.solderBridgeStart){
    for(const pin of electricalForProject(project).pins){
      if(!pin.hole||incoming.some(a=>a.boardId===pin.boardId&&a.hole.column===pin.hole!.column&&a.hole.row===pin.hole!.row))continue;
      const board=assemblyBoards(project).find(b=>b.id===pin.boardId);if(!board)continue;
      const [x,,z]=boardHoleWorld(board,pin.hole);
      for(let i=0;i+1<wire.points.length;i++){
        if(closestSegmentDistance(wire.points[i],wire.points[i+1],[x,.06,z],
          [x,-board.definition.thicknessMm-.06,z])<wire.diameterMm/2+board.definition.holeRadiusMm+.1-EPS)
          bareFaults.push({code:'bare-pin-contact',index:i,componentId:pin.componentId});
      }
    }
  }
  return [
    ...bareFaults,
    ...capacityFaults,
    ...validateConductorGeometry(wire,others,.1,allow),
    ...validateBoardGeometry(project,wire),
    ...validateComponentGeometry(wire,obstacles),
  ];
}

