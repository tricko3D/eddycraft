import {assemblyBoards, type BoardHole, type ElectricalJunction,
  type ProjectDocument, type WirePath} from './document';
import {boardHoleWorld,drilledHoleAtLocalXZ,worldToBoardXZ} from './geometry/board-frames';
import { subtract, type Vec3 } from './geometry';
import { isPhysicalWireEdit, routeThroughHoles } from './route-drag';

/** Stable route geometry edits, independent of any viewport mesh. */
function headingOf(points:readonly Vec3[],fallback:WirePath['heading']):WirePath['heading']{
  for(let i=points.length-1;i>0;i--){
    const dx=points[i][0]-points[i-1][0],dz=points[i][2]-points[i-1][2];
    const d=Math.hypot(dx,dz);
    if(d>1e-6)return [dx/d,dz/d];
  }
  return fallback;
}
function edit(project:ProjectDocument,wire:WirePath,points:Vec3[]):WirePath|null{
  const next:WirePath={...wire,points,heading:headingOf(points,wire.heading)};
  if(!isPhysicalWireEdit(wire,next,project))return null;
  return {...next,throughHoles:routeThroughHoles(next,project)};
}
export function insertWireBend(project:ProjectDocument,wire:WirePath,
  segmentIndex:number):WirePath|null{
  if(!Number.isInteger(segmentIndex)||segmentIndex<0||
    segmentIndex>=wire.points.length-1)return null;
  const from=wire.points[segmentIndex],to=wire.points[segmentIndex+1];
  const middle:Vec3=[
    (from[0]+to[0])/2,(from[1]+to[1])/2,(from[2]+to[2])/2,
  ];
  if(Math.hypot(...subtract(to,from))<0.0001)return null;
  return edit(project,wire,[
    ...wire.points.slice(0,segmentIndex+1),
    middle,
    ...wire.points.slice(segmentIndex+1),
  ]);
}
export function removeWireBend(project:ProjectDocument,wire:WirePath,
  vertexIndex:number):WirePath|null{
  if(!Number.isInteger(vertexIndex)||vertexIndex<=0||
    vertexIndex>=wire.points.length-1)return null;
  return edit(project,wire,wire.points.filter((_,i)=>i!==vertexIndex));
}
/** Move an arbitrary conductor segment in one constrained world-axis step.
 * The first segment is not movable because its start belongs to a soldered
 * physical hole. Neighbouring segments retain their shared bend vertices. */
export function translateWireSegment(project:ProjectDocument,wire:WirePath,
  segmentIndex:number,delta:Vec3):WirePath|null{
  if(!Number.isInteger(segmentIndex)||segmentIndex<1||
    segmentIndex>=wire.points.length-1||
    delta.some(n=>!Number.isFinite(n)))return null;
  const points=wire.points.map((point,index):Vec3=>
    index===segmentIndex||index===segmentIndex+1
      ?[point[0]+delta[0],point[1]+delta[1],point[2]+delta[2]]:point);
  return edit(project,wire,points);
}

/** Closest points on two finite segments. A candidate is only suggested
 * when their centerlines genuinely meet; it never implies a solder joint. */
function closestSegments(a:Vec3,b:Vec3,c:Vec3,d:Vec3):
  {point:Vec3;distance:number}|null{
  const u=subtract(b,a),v=subtract(d,c),w=subtract(a,c);
  const dot=(x:Vec3,y:Vec3)=>x[0]*y[0]+x[1]*y[1]+x[2]*y[2];
  const aa=dot(u,u),bb=dot(u,v),cc=dot(v,v),dd=dot(u,w),ee=dot(v,w);
  if(aa<1e-12||cc<1e-12)return null;
  const denom=aa*cc-bb*bb;
  let s=denom>1e-9?Math.max(0,Math.min(1,(bb*ee-cc*dd)/denom)):0;
  let t=Math.max(0,Math.min(1,(bb*s+ee)/cc));
  s=Math.max(0,Math.min(1,(bb*t-dd)/aa));
  t=Math.max(0,Math.min(1,(bb*s+ee)/cc));
  const p:Vec3=[a[0]+s*u[0],a[1]+s*u[1],a[2]+s*u[2]];
  const q:Vec3=[c[0]+t*v[0],c[1]+t*v[1],c[2]+t*v[2]];
  return {point:[(p[0]+q[0])/2,(p[1]+q[1])/2,(p[2]+q[2])/2],
    distance:Math.hypot(...subtract(p,q))};
}
export function candidateWireJunctions(project:ProjectDocument,wireId:string):
  {otherWireId:string;pointMm:Vec3}[]{
  const target=project.wires.find(w=>w.id===wireId);
  if(!target)return [];
  const found:{otherWireId:string;pointMm:Vec3}[]=[];
  for(const other of project.wires){
    if(other.id===wireId)continue;
    for(let i=1;i<target.points.length;i++)
      for(let j=1;j<other.points.length;j++){
        const closest=closestSegments(target.points[i-1],target.points[i],
          other.points[j-1],other.points[j]);
        if(!closest||closest.distance>0.06)continue;
        if(found.some(item=>item.otherWireId===other.id&&
          Math.hypot(...subtract(item.pointMm,closest.point))<0.06))continue;
        found.push({otherWireId:other.id,pointMm:closest.point});
      }
  }
  return found;
}
export function wireJunctionsValid(project:ProjectDocument,
  nextWire:WirePath):boolean{
  const changed={...project,wires:project.wires.map(w=>
    w.id===nextWire.id?nextWire:w)};
  // Preserve authored solder semantics; editing geometry must not silently
  // detach any existing solder tap. The caller can remove the tap explicitly.
  return (project.junctions??[]).every(j=>
    !j.wireIds.includes(nextWire.id)||validJunctionOnDocument(changed,j));
}
import { validElectricalJunction as validJunctionOnDocument } from './electrical';
export function addSolderTap(project:ProjectDocument,firstId:string,
  secondId:string,pointMm:Vec3):ElectricalJunction|null{
  if(firstId===secondId)return null;
  const junction:ElectricalJunction={id:crypto.randomUUID(),kind:'solderedTap',
    wireIds:[firstId,secondId],pointMm};
  return validJunctionOnDocument(project,junction)?junction:null;
}


/** Inspect actual wire endpoints that lie at a physical drilled-hole pad.
 * Do not scan every board hole or electrically join a visual crossing.
 * Explicit soldering a candidate becomes an undoable document junction. */
export function candidateWireHoleTaps(project:ProjectDocument,wireId:string):
  {boardId:string;hole:BoardHole}[]{
  const wire=project.wires.find(w=>w.id===wireId);
  if(!wire)return [];
  const boards=assemblyBoards(project);
  const primaryId=boards[0].id;
  const occupied=new Set<string>([
    wire.start,
    ...(wire.throughHoles??[]),
  ].map(contact=>{
    const boardId=contact.boardId??primaryId;
    return boardId+':'+contact.hole.column+':'+contact.hole.row;
  }));
  for(const joint of project.junctions??[])
    if(joint.kind==='solderedHole'&&joint.wireIds[0]===wireId)
      occupied.add(joint.boardId+':'+joint.hole.column+':'+joint.hole.row);
  const found:{boardId:string;hole:BoardHole}[]=[];
  for(const board of boards)for(const point of wire.points){
    const [lx,lz]=worldToBoardXZ(board,point[0],point[2]);
    const hole=drilledHoleAtLocalXZ(board.definition,lx,lz);
    if(!hole)continue;
    const [x,,z]=boardHoleWorld(board,hole);
    if(Math.hypot(x-point[0],z-point[2])>0.06)continue;
    if(Math.min(Math.abs(point[1]),Math.abs(point[1]+board.definition.thicknessMm))>0.4)
      continue;
    const key=board.id+':'+hole.column+':'+hole.row;
    if(occupied.has(key))continue;
    const candidate={id:'candidate',kind:'solderedHole' as const,
      wireIds:[wireId] as [string],boardId:board.id,hole};
    if(!validJunctionOnDocument(project,candidate))continue;
    occupied.add(key);
    found.push({boardId:board.id,hole});
  }
  return found;
}
