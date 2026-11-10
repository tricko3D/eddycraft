import type {ProjectDocument,BoardHole,WirePath} from '../../domain/document';
import {assemblyBoards} from '../../domain/document';
import {boardHoleWorld,drilledHoleAtLocalXZ,worldToBoardXZ} from '../../domain/geometry/board-frames';
import {closestSegmentDistance,onSegment,EPS} from './geometry';
import type {Vec3} from '../../domain/geometry';
import type {PhysicalWire} from '../model/wire';

export type ExplicitJunction = NonNullable<ProjectDocument['junctions']>[number];

/** Physical contact is intentional, never inferred from an intersection.
 * Wire-to-wire taps require a valid contact on each declared conductor.
 */
export function validJunction(project:ProjectDocument,j:ExplicitJunction):boolean {
  const wires=j.wireIds.map(id=>project.wires.find(w=>w.id===id));
  if(wires.some(w=>!w)||new Set(j.wireIds).size!==j.wireIds.length)return false;
  if(j.kind==='solderedTap')
    return j.wireIds.length>=2&&wires.every(w=>
      (w!.points as Vec3[]).some((p,i,points)=>
        i>0&&onSegment(j.pointMm,points[i-1],p,.08)));
  if(j.kind==='solderedHole'){
    if(j.wireIds.length!==1)return false;
    const board=assemblyBoards(project).find(b=>b.id===j.boardId);
    if(!board||j.hole.row<0||j.hole.column<0 ||
      j.hole.row>=board.definition.rows||j.hole.column>=board.definition.columns)
      return false;
    const [x,,z]=boardHoleWorld(board,j.hole);
    const wire=wires[0]!;
    return wire.points.some((p,i,points)=>{
      if(i===0)return false;
      for(const y of [.06,-board.definition.thicknessMm-.06]){
        if(onSegment([x,y,z],points[i-1],p,.36))return true;
      }
      return false;
    });
  }
  return false;
}
export function validJunctionsAfterEdit(
  project:ProjectDocument,changed:WirePath,
):boolean {
  const next={...project,wires:project.wires.map(w=>w.id===changed.id?changed:w)};
  return (project.junctions??[]).every(j=>
    !j.wireIds.includes(changed.id)||validJunction(next,j));
}
export function solderedSites(project:ProjectDocument,wire:WirePath):
  {boardId:string;hole:Pick<BoardHole,'column'|'row'>}[] {
  const contacts=[{boardId:wire.start.boardId,hole:wire.start.hole}];
  if(wire.end.kind==='connected')
    contacts.push({boardId:wire.end.anchor.boardId,hole:wire.end.anchor.hole});
  if(wire.solderBridgeStart)
    contacts.push({boardId:wire.solderBridgeStart.boardId,hole:wire.solderBridgeStart.hole});
  for(const j of project.junctions??[])
    if(j.kind==='solderedHole'&&j.wireIds[0]===wire.id)
      contacts.push({boardId:j.boardId,hole:j.hole});
  const dedup=new Map<string,typeof contacts[number]>();
  for(const contact of contacts)dedup.set(
    contact.boardId+':'+contact.hole.column+':'+contact.hole.row,contact);
  return [...dedup.values()];
}
export interface SolderCandidate {
  otherWireId:string;
  pointMm:Vec3;
}
/** These candidate intersections do not imply an electrical connection.
 * The user must deliberately create an explicit solder junction.
 */
export function candidateSolderTaps(project:ProjectDocument,wireId:string):SolderCandidate[]{
  const source=project.wires.find(w=>w.id===wireId);
  if(!source)return [];
  const result:SolderCandidate[]=[];
  for(const other of project.wires){
    if(other.id===wireId)continue;
    for(let i=1;i<source.points.length;i++)
      for(let j=1;j<other.points.length;j++){
        const a=source.points[i-1],b=source.points[i];
        const c=other.points[j-1],d=other.points[j];
        if(closestSegmentDistance(a,b,c,d)>.06)continue;
        // Orthogonal 3D conductor intersections have at least one common
        // coordinate on each 1D segment, with a true shared point.
        const point:[number,number,number]=[...a];
        for(let axis=0;axis<3;axis++){
          if(Math.abs(a[axis]-b[axis])>EPS){
            point[axis]=c[axis];continue;
          }
          if(Math.abs(c[axis]-d[axis])>EPS)point[axis]=a[axis];
        }
        if(!onSegment(point,a,b,.06)||!onSegment(point,c,d,.06))continue;
        if(!result.some(item=>item.otherWireId===other.id&&
          Math.hypot(...item.pointMm.map((v,k)=>v-point[k]))<.06))
          result.push({otherWireId:other.id,pointMm:point});
      }
  }
  return result;
}
export interface HoleTapCandidate {
  boardId:string;hole:BoardHole;
}
export function candidateHoleTaps(project:ProjectDocument,wireId:string):HoleTapCandidate[] {
  const wire=project.wires.find(w=>w.id===wireId);
  if(!wire)return [];
  const occupied=new Set(solderedSites(project,wire).map(contact=>
    contact.boardId+':'+contact.hole.column+':'+contact.hole.row));
  const candidates:HoleTapCandidate[]=[];
  for(const board of assemblyBoards(project))for(const point of wire.points){
    const [x,z]=worldToBoardXZ(board,point[0],point[2]);
    const hole=drilledHoleAtLocalXZ(board.definition,x,z);
    if(!hole)continue;
    const [hx,,hz]=boardHoleWorld(board,hole);
    if(Math.hypot(hx-point[0],hz-point[2])>.06)continue;
    const candidate={id:'candidate',kind:'solderedHole' as const,
      wireIds:[wireId] as [string],boardId:board.id,hole};
    if(occupied.has(board.id+':'+hole.column+':'+hole.row)||
      !validJunction(project,candidate))continue;
    occupied.add(board.id+':'+hole.column+':'+hole.row);
    candidates.push({boardId:board.id,hole});
  }
  return candidates;
}
export function addSolderJunction(
  project:ProjectDocument,a:string,b:string,point:Vec3,
):ExplicitJunction|null {
  if(a===b)return null;
  const j:ExplicitJunction={id:crypto.randomUUID(),kind:'solderedTap',
    wireIds:[a,b],pointMm:point};
  return validJunction(project,j)?j:null;
}
/** Stable connection between two physical anchors must never be inferred
 * by crossing insulated wire meshes. Only junctions join unrelated wires.
 */
export function validateInterWireSeparation(
  wire:PhysicalWire,others:readonly PhysicalWire[],
):boolean {
  return others.every(other=>other.id===wire.id||
    wire.points.slice(1).every((b,i)=>
      other.points.slice(1).every((d,j)=>
        closestSegmentDistance(wire.points[i],b,other.points[j],d)>
          (wire.diameterMm+other.diameterMm)/2-.001)));
}
