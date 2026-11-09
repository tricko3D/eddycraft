import { assemblyBoards, type BoardHole, type BoardInstance, type ProjectDocument } from './document';
import { boardHoleWorld, boardToWorldXZ } from './geometry/board-frames';
import { componentLeadAttachments } from './component-leads';
import { padWorldPositionForPad } from './physical-placement';
import { footprintOf } from './geometry/pad-contacts';
import { type Vec3 } from './geometry';
import {routeThroughHoles} from './route-drag';
import {isRoutableKiCadNet} from './kicad-nets';

export interface ElectricalPin {
  id: string; componentId: string; reference: string; padNumber: string;
  netId: string; point: Vec3; boardId: string; hole?: BoardHole;
}
export interface ElectricalAirwire {
  id: string; netId: string; from: Vec3; to: Vec3;
  fromPinId: string; toPinId: string;
}
export interface ElectricalFault {
  id: string; code: 'short'|'open-net'|'unplaced-pin'|'unsoldered-pin'|'invalid-junction'|'unknown-net';
  message: string; componentId?: string; wireId?: string;
  severity: 'error'|'warning';
}
export interface ElectricalGraph {
  pins: ElectricalPin[]; airwires: ElectricalAirwire[]; faults: ElectricalFault[];
  wireNets: Record<string, string|null>;
  groups: Record<string, string>;
  groupWires: Record<string, string[]>;
}
class DisjointSet {
  private parents = new Map<string,string>();
  add(id:string){if(!this.parents.has(id))this.parents.set(id,id);}
  find(id:string):string{
    this.add(id);
    const parent=this.parents.get(id)!;
    if(parent===id)return id;
    const root=this.find(parent);this.parents.set(id,root);return root;
  }
  join(a:string,b:string){
    const rootA=this.find(a),rootB=this.find(b);
    if(rootA!==rootB)this.parents.set(rootA<rootB?rootB:rootA,rootA<rootB?rootA:rootB);
  }
  entries(){return [...this.parents.keys()];}
}
export function holeElectricalKey(boardId:string,hole:BoardHole):string{
  return 'hole:'+boardId+':'+hole.column+':'+hole.row;
}
function pointOnSegment(point:Vec3,from:Vec3,to:Vec3,tolerance:number):boolean{
  const dx=to[0]-from[0],dy=to[1]-from[1],dz=to[2]-from[2];
  const length2=dx*dx+dy*dy+dz*dz;
  if(length2<1e-12)return false;
  const t=Math.max(0,Math.min(1,((point[0]-from[0])*dx+
    (point[1]-from[1])*dy+(point[2]-from[2])*dz)/length2));
  return Math.hypot(point[0]-(from[0]+t*dx),point[1]-(from[1]+t*dy),
    point[2]-(from[2]+t*dz))<=tolerance;
}
export function wireTouchesPoint(project:ProjectDocument,wireId:string,
  point:Vec3,tolerance=0.08):boolean{
  const wire=project.wires.find(item=>item.id===wireId);
  return Boolean(wire&&wire.points.slice(1).some((to,i)=>
    pointOnSegment(point,wire.points[i],to,tolerance)));
}
function holeTapPoint(board:BoardInstance,hole:BoardHole,bottom:boolean):Vec3{
  const [x,,z]=boardHoleWorld(board,hole);
  return [x,bottom?-board.definition.thicknessMm:0,z];
}
/** No crossing or coincident conductors are connected without an explicit
 * solder joint in the document. Invalid saved junctions never create edges. */
export function validElectricalJunction(project:ProjectDocument,
  junction:NonNullable<ProjectDocument['junctions']>[number]):boolean{
  const ids=junction.wireIds;
  if(new Set(ids).size!==ids.length||
    ids.some(id=>!project.wires.some(w=>w.id===id)))return false;
  if(junction.kind==='solderedTap')
    return ids.length>=2&&ids.every(id=>wireTouchesPoint(project,id,junction.pointMm));
  if(junction.kind!=='solderedHole'||ids.length!==1)return false;
  const board=assemblyBoards(project).find(b=>b.id===junction.boardId);
  if(!board||junction.hole.column<0||junction.hole.row<0||
    junction.hole.column>=board.definition.columns||
    junction.hole.row>=board.definition.rows)return false;
  return wireTouchesPoint(project,ids[0],holeTapPoint(board,junction.hole,false),0.4)||
    wireTouchesPoint(project,ids[0],holeTapPoint(board,junction.hole,true),0.4);
}
export function electricalNetColor(netId:string|null):string{
  if(!netId)return '#9A9DA5';
  let hash=2166136261;
  for(const ch of netId)hash=Math.imul(hash^ch.charCodeAt(0),16777619);
  const hue=((hash>>>0)%360)/60;
  const saturation=.69,lightness=.48;
  const chroma=(1-Math.abs(2*lightness-1))*saturation;
  const secondary=chroma*(1-Math.abs(hue%2-1));
  const [r,g,b]=hue<1?[chroma,secondary,0]:hue<2?[secondary,chroma,0]:
    hue<3?[0,chroma,secondary]:hue<4?[0,secondary,chroma]:
    hue<5?[secondary,0,chroma]:[chroma,0,secondary];
  const shift=lightness-chroma/2;
  return '#'+[r,g,b].map(channel=>
    Math.round((channel+shift)*255).toString(16).padStart(2,'0')).join('');
}
export function projectNetColor(project:ProjectDocument,netId:string|null):string{
  return netId?(project.netColors?.[netId]??electricalNetColor(netId)):
    electricalNetColor(null);
}
/** Recompute on document changes. Pads, wires and soldered holes are
 * electrical vertices; visual solder or physical proximity alone is not. */
export function analyzeElectrical(project:ProjectDocument):ElectricalGraph{
  const dsu=new DisjointSet();
  const pins:ElectricalPin[]=[],faults:ElectricalFault[]=[];
  const boards=assemblyBoards(project),primary=boards[0];
  const expectations:{node:string;netId:string}[]=[];
  const reported=new Set<string>();
  const emit=(code:ElectricalFault['code'],message:string,componentId?:string,
    wireId?:string,severity:ElectricalFault['severity']='error')=>{
    const id=[code,componentId??'',wireId??'',message].join(':');
    if(reported.has(id))return;
    reported.add(id);
    faults.push({id,code,message,componentId,wireId,severity});
  };
  for(const wire of project.wires){
    const node='wire:'+wire.id;
    dsu.add(node);
    if(wire.netId)expectations.push({node,netId:wire.netId});
    const verifiedThroughHoles=routeThroughHoles(wire,project);
    // Persisted legacy transition metadata is advisory until geometry proves
    // a conductor really crosses the substrate at the exact drilled hole.
    const verified=new Set(verifiedThroughHoles.map(j=>
      holeElectricalKey(j.boardId??primary.id,j.hole)));
    for(const joint of wire.throughHoles??[]){
      const key=holeElectricalKey(joint.boardId??primary.id,joint.hole);
      if(!verified.has(key))emit('invalid-junction',
        'Wire '+wire.id.slice(0,8)+': a stored through-hole joint does not match the physical route.',
        undefined,wire.id);
    }
    const contacts=[{boardId:wire.start.boardId??primary.id,hole:wire.start.hole},
      ...(wire.end.kind==='connected'
        ?[{boardId:wire.end.boardId,hole:wire.end.hole}]:[]),
      ...verifiedThroughHoles.map(joint=>({
        boardId:joint.boardId??primary.id,hole:joint.hole,
      }))];
    for(const contact of contacts)if(boards.some(b=>b.id===contact.boardId))
      dsu.join(node,holeElectricalKey(contact.boardId,contact.hole));
  }
  const placed=new Map((project.placements??[]).map(p=>[p.componentId,p]));
  const knownNets=new Set<string>();
  for(const source of project.kicad?.components??[]){
    const placement=placed.get(source.id);
    const footprint=footprintOf(project,source.id);
    const connected=Object.entries(source.pins).filter(([,net])=>isRoutableKiCadNet(net));
    for(const [,net] of connected)knownNets.add(net);
    if(!connected.length)continue;
    if(!placement||!footprint){
      emit('unplaced-pin',source.reference+': '+
        (!placement?'not placed':'footprint unavailable')+
        '; electrical connections cannot be verified.',source.id,undefined,'warning');
      continue;
    }
    const board=boards.find(b=>b.id===(placement.boardId??primary.id));
    if(!board)continue;
    const attachments=new Map(componentLeadAttachments(
      board.definition,placement,footprint).map(a=>[a.padIndex,a]));
    const matched=new Set<string>();
    footprint.pads.forEach((pad,index)=>{
      const netId=source.pins[pad.number];
      if(!netId || !isRoutableKiCadNet(netId))return;
      matched.add(pad.number);
      const [lx,ly,lz]=padWorldPositionForPad(board.definition,placement,footprint,pad);
      const [x,z]=boardToWorldXZ(board,lx,lz);
      const id='pad:'+source.id+':'+index;
      const attachment=attachments.get(index);
      const pin:ElectricalPin={
        id,componentId:source.id,reference:source.reference,
        padNumber:pad.number,netId,boardId:board.id,
        point:[x,ly,z],...(attachment?{hole:attachment.hole}:{})
      };
      pins.push(pin);
      dsu.add(id);expectations.push({node:id,netId});
      if(attachment)dsu.join(id,holeElectricalKey(board.id,attachment.hole));
      else emit('unsoldered-pin',source.reference+' pin '+pad.number+
        ': no valid soldered through-hole attachment.',source.id,undefined,'warning');
    });
    for(const [number] of connected)if(!matched.has(number))
      emit('unsoldered-pin',source.reference+' pin '+number+
        ': no matching physical footprint pad.',source.id,undefined,'warning');
  }
  for(const junction of project.junctions??[]){
    if(!validElectricalJunction(project,junction)){
      emit('invalid-junction','Solder junction '+junction.id+
        ' does not touch its declared conductors.');
      continue;
    }
    const wire='wire:'+junction.wireIds[0];
    if(junction.kind==='solderedTap'){
      for(const id of junction.wireIds.slice(1))dsu.join(wire,'wire:'+id);
    }else dsu.join(wire,holeElectricalKey(junction.boardId,junction.hole));
  }
  for(const wire of project.wires)if(wire.netId&&project.kicad&&!knownNets.has(wire.netId))
    emit('unknown-net','Wire '+wire.id.slice(0,8)+
      ' references an unknown KiCad net: '+wire.netId,undefined,wire.id,'warning');

  const groups:Record<string,string>={},groupWires:Record<string,string[]>={};
  for(const node of dsu.entries())groups[node]=dsu.find(node);
  for(const wire of project.wires){
    const root=dsu.find('wire:'+wire.id);
    (groupWires[root]??=[]).push(wire.id);
  }
  const rootNets=new Map<string,Set<string>>();
  for(const item of expectations){
    const root=dsu.find(item.node),nets=rootNets.get(root)??new Set<string>();
    nets.add(item.netId);rootNets.set(root,nets);
  }
  for(const [root,nets] of rootNets)if(nets.size>1)
    emit('short','Physical short between KiCad nets '+[...nets].sort().join(' and ')+'.',
      undefined,groupWires[root]?.[0]);
  const wireNets:Record<string,string|null>={};
  for(const wire of project.wires){
    const nets=rootNets.get(dsu.find('wire:'+wire.id));
    wireNets[wire.id]=nets?.size===1?[...nets][0]:null;
  }

  const airwires:ElectricalAirwire[]=[];
  const byNet=new Map<string,ElectricalPin[]>();
  for(const pin of pins){
    const list=byNet.get(pin.netId)??[];
    list.push(pin);byNet.set(pin.netId,list);
  }
  for(const [netId,netPins] of byNet){
    const byGroup=new Map<string,ElectricalPin[]>();
    for(const pin of netPins){
      const root=dsu.find(pin.id),list=byGroup.get(root)??[];
      list.push(pin);byGroup.set(root,list);
    }
    const clusters=[...byGroup.values()];
    if(clusters.length<2)continue;
    const candidates:{a:number;b:number;from:ElectricalPin;to:ElectricalPin;distance:number}[]=[];
    for(let a=0;a<clusters.length;a++)for(let b=a+1;b<clusters.length;b++){
      let best:typeof candidates[number]|undefined;
      for(const from of clusters[a])for(const to of clusters[b]){
        const distance=Math.hypot(from.point[0]-to.point[0],
          from.point[1]-to.point[1],from.point[2]-to.point[2]);
        if(!best||distance<best.distance)best={a,b,from,to,distance};
      }
      if(best)candidates.push(best);
    }
    candidates.sort((a,b)=>a.distance-b.distance||
      a.from.id.localeCompare(b.from.id)||a.to.id.localeCompare(b.to.id));
    const clusterDSU=new DisjointSet();
    for(const candidate of candidates){
      const a=String(candidate.a),b=String(candidate.b);
      if(clusterDSU.find(a)===clusterDSU.find(b))continue;
      clusterDSU.join(a,b);
      airwires.push({
        id:'air:'+netId+':'+candidate.from.id+':'+candidate.to.id,
        netId,from:candidate.from.point,to:candidate.to.point,
        fromPinId:candidate.from.id,toPinId:candidate.to.id,
      });
    }
    emit('open-net','Net '+netId+': '+clusters.length+
      ' disconnected physical groups ('+(clusters.length-1)+' missing link(s)).',
      netPins[0].componentId);
  }
  return {pins,airwires,faults,wireNets,groups,groupWires};
}


/** Immutable ProjectDocument revisions are the cache boundary. This shared
 * graph is reused by the viewport, inspector and Problems on the same commit.
 * Direct test fixtures that mutate objects can call analyzeElectrical afresh. */
const electricalByRevision=new WeakMap<ProjectDocument,ElectricalGraph>();
export function electricalForProject(project:ProjectDocument):ElectricalGraph{
  const prior=electricalByRevision.get(project);
  if(prior)return prior;
  const computed=analyzeElectrical(project);
  electricalByRevision.set(project,computed);
  return computed;
}


/** An explicit soldered termination is independent of KiCad net completion.
 * A wire can be soldered to a conductor and still belong to an open net. */
export function wireEndIsSoldered(project:ProjectDocument,wireId:string):boolean{
  const wire=project.wires.find(item=>item.id===wireId);
  if(!wire)return false;
  if(wire.end.kind==='connected')return true;
  const last=wire.points[wire.points.length-1];
  const boards=assemblyBoards(project);
  const touchesHole=(boardId:string,hole:BoardHole)=>{
    const board=boards.find(item=>item.id===boardId);
    if(!board)return false;
    const [x,,z]=boardHoleWorld(board,hole);
    return Math.hypot(x-last[0],z-last[2])<=0.1 &&
      Math.min(Math.abs(last[1]),Math.abs(last[1]+board.definition.thicknessMm))<=0.4;
  };
  for(const joint of project.junctions??[]){
    if(!joint.wireIds.includes(wireId)||!validElectricalJunction(project,joint))continue;
    if(joint.kind==='solderedTap' &&
      Math.hypot(last[0]-joint.pointMm[0],
        last[1]-joint.pointMm[1],last[2]-joint.pointMm[2])<=0.1)return true;
    if(joint.kind==='solderedHole'&&touchesHole(joint.boardId,joint.hole))return true;
  }
  for(const joint of routeThroughHoles(wire,project))
    if(touchesHole(joint.boardId??boards[0].id,joint.hole))return true;
  return false;
}
