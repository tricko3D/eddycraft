import {closestSegmentDistance} from '../../wiring/engine/geometry';
import {assemblyBoards,type ProjectDocument,type BoardInstance,type ComponentPlacement} from '../document';
import {boardPhysicalSize} from '../board-assembly';
import {boardToWorldXZ,worldToBoardXZ,boardHoleWorld} from '../geometry/board-frames';
import {componentFrame,padWorldPositionForPad} from '../physical-placement';
import {componentLeadAttachments} from '../component-leads';
import {isStagedOffBoard} from '../placement-validation';
import {buildBacksideFootprintLegend} from '../backside-footprint';
import {exposedSegments} from '../../wiring/engine/stripping';
import {electricalForProject,type ElectricalGraph,type ElectricalPin} from '../electrical';
import {displayKiCadNetName} from '../kicad-nets';
import type {PhysicalWire,WireAnchor} from '../../wiring/model/wire';
import type {Vec3} from '../geometry';
import type {BuildGuideState,GuideJoint,GuidePlan,GuideQuestion,GuideSlide,GuideSubstep,WireAllowance,WirePreparation} from './types';
export const mm=(n:number)=>n.toFixed(2).replace(/\.00$/,'');
export const distance=(a:Vec3,b:Vec3)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
export function designSnapshot(p:ProjectDocument):string {
  return JSON.stringify({id:p.id,board:p.board,boardInstances:p.boardInstances,placements:p.placements,
    wires:p.wires,junctions:p.junctions,kicad:p.kicad?{components:p.kicad.components,footprints:p.kicad.footprints}:undefined});
}
export function newGuide(p:ProjectDocument):BuildGuideState {
  return {version:1,baseline:designSnapshot(p),started:false,reviewed:false,disclaimerAccepted:false,
    completed:[],activeStepId:'',answers:{},allowances:{}};
}
export function changedObjects(baseline:string,p:ProjectDocument):string[] {
  try {
    const b=JSON.parse(baseline) as ProjectDocument;
    const ids=new Set<string>();
    for(const key of ['wires','placements'] as const){
      const before=new Map((b[key]??[]).map(x=>['id' in x?x.id:x.componentId,JSON.stringify(x)]));
      for(const x of p[key]??[]){const id='id' in x?x.id:x.componentId;if(before.get(id)!==JSON.stringify(x))ids.add(id);before.delete(id);}
      before.forEach((_,id)=>ids.add(id));
    }
    if(JSON.stringify(b.boardInstances??b.board)!==JSON.stringify(p.boardInstances??p.board))ids.add('Board geometry / orientation');
    if(JSON.stringify(b.kicad)!==JSON.stringify(p.kicad?{components:p.kicad.components,footprints:p.kicad.footprints}:undefined))ids.add('Component / footprint source');
    if(JSON.stringify(b.junctions)!==JSON.stringify(p.junctions))ids.add('Solder junctions');
    return [...ids];
  }catch{return ['Unrecognized build reference'];}
}
export function boardDot(board:BoardInstance):Vec3 {
  const [w,d]=boardPhysicalSize(board.definition);
  const [x,z]=boardToWorldXZ(board,-w/2+1,-d/2+1);return [x,.15,z];
}
export function placementGeometry(p:ProjectDocument,placement:ComponentPlacement){
  const boards=assemblyBoards(p),board=boards.find(b=>b.id===(placement.boardId??boards[0].id));
  const component=p.kicad?.components.find(c=>c.id===placement.componentId);
  const footprint=component&&p.kicad?.footprints?.[component.footprint];
  if(!board||!component||!footprint)return null;
  const transform=(x:number,z:number):Vec3=>{
    const local=padWorldPositionForPad(board.definition,placement,footprint,
      {number:'',kind:'',shape:'',atMm:[x,z],rotationDeg:0,sizeMm:[0,0],drillMm:null,layers:[]});
    const [wx,wz]=boardToWorldXZ(board,local[0],local[2]);return [wx,local[1],wz];
  };
  const frame=componentFrame(board.definition,placement,footprint);
  const [x,z]=boardToWorldXZ(board,frame.position[0],frame.position[2]);
  const legend=buildBacksideFootprintLegend(footprint,component);
  const outlines=legend.outlines.map(line=>line.points.map(pt=>transform(...pt)));
  const pads=footprint.pads.map(pad=>({number:pad.number,point:transform(...pad.atMm),sizeMm:pad.sizeMm}));
  return {board,component,footprint,transform,outlines,pads,anchor:[x,frame.position[1],z] as unknown as Vec3};
}

/** Use the real KiCad/net graph to describe what a conductor joins.
 * An endpoint is only called a direct pin connection when it occupies that exact hole.
 * A bus segment never claims to directly connect arbitrary components on its net. */
export function wireConnectionTitle(p:ProjectDocument,w:PhysicalWire,index:number,graph:ElectricalGraph=electricalForProject(p)):string {
  const net=graph.wireNets[w.id],name=net?displayKiCadNetName(net):'Unidentified net';
  const component=(pin:ElectricalPin)=>p.kicad?.components.find(c=>c.id===pin.componentId);
  const pinName=(pin:ElectricalPin)=>{
    const part=component(pin);
    const human=part?.value?.replace(/_DevKitC.*$/i,'').replace(/_[LR]$/i,'').replace(/_/g,' ').trim();
    return (human&&human!==pin.reference?human+' ('+pin.reference+')':pin.reference)+' '+name;
  };
  const hit=(boardId:string,hole:{column:number;row:number})=>graph.pins.find(pin=>pin.boardId===boardId&&
    pin.hole?.column===hole.column&&pin.hole?.row===hole.row&&(!net||pin.netId===net));
  const a=hit(w.start.boardId,w.start.hole);
  const end=w.end.kind==='connected'?w.end.anchor:undefined;
  const b=end?hit(end.boardId,end.hole):undefined;
  const holeName=(boardId:string,hole:{column:number;row:number})=>{
    const board=assemblyBoards(p).find(b=>b.id===boardId);
    return (board?.name??'Board')+' C'+(hole.column+1)+' R'+(hole.row+1);
  };
  const from=a?pinName(a):holeName(w.start.boardId,w.start.hole);
  const to=b?pinName(b):end?holeName(end.boardId,end.hole):'open end';
  if(a&&b)return 'Wire '+index+' · '+from+' → '+to;
  const wireGroup=graph.groups['wire:'+w.id];
  const groupPins=wireGroup?graph.pins.filter(pin=>graph.groups[pin.id]===wireGroup&&(!net||pin.netId===net)):[];
  const near=(point:Vec3,exclude?:string)=>groupPins
    .filter(pin=>!exclude||pin.componentId!==exclude)
    .slice().sort((x,y)=>distance(x.point,point)-distance(y.point,point))[0];
  // Missing direct pin endpoints are reported as *network membership*, not fabricated direct contacts.
  const nearStart=near(w.points[0]),nearEnd=near(w.points.at(-1)!,nearStart?.componentId);
  if(groupPins.length>1&&nearStart&&nearEnd){
    return 'Wire '+index+' · '+pinName(nearStart)+' ↔ '+pinName(nearEnd)+' (shared '+name+' network)';
  }
  return 'Wire '+index+' · '+from+' → '+to+(net&&!a&&!b?' ('+name+' network)':'');
}

export function prepareWire(w:PhysicalWire,allowance?:WireAllowance):WirePreparation {
  // Standard preparation leaves 3 mm at each end for joining and trimming after fitting.
  // Persisted custom allowances remain readable for existing guides.
  
  const lengths=w.points.slice(1).map((pt,i)=>distance(pt,w.points[i]));
  const offsets=[0];lengths.forEach(l=>offsets.push(offsets.at(-1)!+l));
  const pathMm=offsets.at(-1)!;
  const stripMm=3+Math.min(2,pathMm/2);
  const a=allowance??{startMm:3,endMm:3,stripStartMm:stripMm,stripEndMm:stripMm};
  const intervals=exposedSegments(w).map(i=>({fromMm:a.startMm+offsets[i.segmentIndex]+lengths[i.segmentIndex]*i.startT,
    toMm:a.startMm+offsets[i.segmentIndex]+lengths[i.segmentIndex]*i.endT}));
  const cutMm=pathMm+a.startMm+a.endMm;
  if(w.construction==='bareWire')intervals.push({fromMm:0,toMm:cutMm});
  else intervals.push({fromMm:0,toMm:a.stripStartMm},{fromMm:cutMm-a.stripEndMm,toMm:cutMm});
  const exposed=intervals.filter(i=>i.toMm>i.fromMm).sort((x,y)=>x.fromMm-y.fromMm).reduce<typeof intervals>((all,i)=>{
    const last=all.at(-1);if(last&&i.fromMm<=last.toMm+1e-6)last.toMm=Math.max(last.toMm,i.toMm);else all.push({...i});return all;
  },[]);
  const bends=lengths.slice(1).flatMap((length,i)=>{
    const before=w.points[i],at=w.points[i+1],after=w.points[i+2],l=lengths[i];
    if(length<1e-6||l<1e-6)return [];
    const direction=after.map((v,k)=>(v-at[k])/length) as unknown as Vec3;
    const dot=direction.reduce((sum,v,k)=>sum+v*(at[k]-before[k])/l,0);
    const angleDeg=Math.acos(Math.max(-1,Math.min(1,dot)))*180/Math.PI;
    return angleDeg<.01?[]:[{atMm:a.startMm+offsets[i+1],segmentMm:l,angleDeg,direction,point:at}];
  });
  return {pathMm,cutMm,startStripMm:exposed[0]?.fromMm===0?exposed[0].toMm:0,
    endStripMm:exposed.at(-1)?.toMm===cutMm?cutMm-exposed.at(-1)!.fromMm:0,exposed,bends,allowance:a};
}
const jointKey=(a:WireAnchor)=>`${a.boardId}:${a.hole.column}:${a.hole.row}`;
export function guideJoints(p:ProjectDocument):GuideJoint[]{
  const sites=new Map<string,GuideJoint>(),boards=assemblyBoards(p);
  const site=(a:WireAnchor)=>{
    const key=jointKey(a),board=boards.find(b=>b.id===a.boardId);
    let s=sites.get(key);if(!s){s={key,boardId:a.boardId,column:a.hole.column,row:a.hole.row,
      ends:[],pins:[],componentIds:[],wireIds:[],jointKey:key,point:board?boardHoleWorld(board,a.hole):undefined};sites.set(key,s);}return s;
  };
  for(const w of p.wires){
    const endpoints:{a:WireAnchor;end:'start'|'end'}[]=[{a:w.start,end:'start'}];
    if(w.end.kind==='connected')endpoints.push({a:w.end.anchor,end:'end'});
    if(w.solderBridgeStart)endpoints.push({a:w.solderBridgeStart,end:'start'});
    for(const {a,end} of endpoints){const s=site(a);if(!s.ends.some(e=>e.wireId===w.id&&e.end===end))s.ends.push({wireId:w.id,end,face:a.face});if(!s.wireIds.includes(w.id))s.wireIds.push(w.id);}
  }
  for(const pl of p.placements??[]){
    const g=placementGeometry(p,pl);if(!g)continue;
    for(const lead of componentLeadAttachments(g.board.definition,pl,g.footprint)){
      const s=site({boardId:g.board.id,hole:lead.hole,face:pl.side});
      s.pins.push({componentId:pl.componentId,pin:lead.padNumber});if(!s.componentIds.includes(pl.componentId))s.componentIds.push(pl.componentId);
    }
  }
  for(const junction of p.junctions??[])if(junction.kind==='solderedHole'&&p.wires.some(w=>w.id===junction.wireIds[0])){
    const s=site({boardId:junction.boardId,hole:junction.hole,face:'top'});
    if(!s.wireIds.includes(junction.wireIds[0]))s.wireIds.push(junction.wireIds[0]);
  }
  return [...sites.values()];
}
export interface GuideObstacle {componentId:string;min:Vec3;max:Vec3}
/** Segment/slab overlap, conservative bounds used only to ask access questions. */
export function segmentBox(a:Vec3,b:Vec3,min:Vec3,max:Vec3):boolean {
  let enter=0,leave=1;
  for(let k=0;k<3;k++){const d=b[k]-a[k];if(Math.abs(d)<1e-9){if(a[k]<min[k]||a[k]>max[k])return false;continue;}
    const t0=(min[k]-a[k])/d,t1=(max[k]-a[k])/d;enter=Math.max(enter,Math.min(t0,t1));leave=Math.min(leave,Math.max(t0,t1));if(enter>leave)return false;}
  return true;
}
export function accessQuestions(p:ProjectDocument,obstacles:readonly GuideObstacle[]=[]):GuideQuestion[]{
  const questions:GuideQuestion[]=[];
  for(const pl of p.placements??[]){const g=placementGeometry(p,pl);if(!g)continue;
    questions.push({id:`mount:${pl.componentId}`,kind:'mounting',title:`Verify ${g.component.reference} on the ${pl.side==='top'?'component':'solder'} face`,
      explanation:'Compare the real part, pin numbering and polarity with this orientation. Can you insert it from this face and reach its pins to solder? The model cannot establish tool access or the real part’s polarity.',componentIds:[pl.componentId],wireIds:[],boardId:g.board.id,point:g.anchor});
    let boxes=obstacles.filter(o=>o.componentId===pl.componentId);
    const modelKnown=boxes.length>0;
    if(!modelKnown){
      const [x0,z0,x1,z1]=g.footprint.boundsMm;
      const corners=[[x0,z0],[x1,z0],[x1,z1],[x0,z1]].map(([x,z])=>g.transform(x,z));
      boxes=[{componentId:pl.componentId,min:[Math.min(...corners.map(x=>x[0])),pl.side==='top'?0:-g.board.definition.thicknessMm-20,Math.min(...corners.map(x=>x[2]))],
        max:[Math.max(...corners.map(x=>x[0])),pl.side==='top'?20:-g.board.definition.thicknessMm,Math.max(...corners.map(x=>x[2]))]}];
    }
    for(const w of p.wires){
      const hits=w.points.slice(1).flatMap((b,i)=>boxes.some(box=>{
        // Extend towards board surface to catch runs underneath raised modules.
        const min=box.min.map((v,k)=>k===1?Math.min(v,pl.side==='top'?0:-g.board.definition.thicknessMm):v-2) as unknown as Vec3;
        const max=box.max.map((v,k)=>k===1?Math.max(v,pl.side==='top'?0:-g.board.definition.thicknessMm):v+2) as unknown as Vec3;
        return segmentBox(w.points[i],b,min,max);
      })?[i]:[]);
      if(!hits.length)continue;
      const point=w.points[hits[0]];
      questions.push({id:`access:${pl.componentId}:${w.id}`,kind:'access',title:`Wire ${p.wires.indexOf(w)+1} near ${g.component.reference}`,
        explanation:`Segments ${hits.map(i=>i+1).join(', ')} pass beneath or close to this part on the ${pl.side==='top'?'component':'solder'} face. Can you insert the pre-bent wire after mounting it? ${modelKnown?'Conservative model bounds identify an access concern, not a proven collision.':'Model bounds are unavailable; this is a footprint-based access question with unknown body height.'} If no, this wire group is scheduled before the part. Reroute or increase board spacing if that is still impractical.`,componentIds:[pl.componentId],wireIds:[w.id],boardId:g.board.id,point});
      for(const [idx,pt] of [[0,w.points[0]],[w.points.length-1,w.points.at(-1)!]] as [number,Vec3][]){
        if(!boxes.some(box=>segmentBox(pt,pt,[box.min[0]-2,-100,box.min[2]-2],[box.max[0]+2,100,box.max[2]+2])))continue;
        questions.push({id:`solder-access:${pl.componentId}:${w.id}:${idx}`,kind:'solder-access',title:`Solder access for wire ${p.wires.indexOf(w)+1} beside ${g.component.reference}`,
          explanation:'This endpoint projects near the part. Can you reach the joint with the iron, including from the other board face, after all its leads and wires are inserted? Earlier wire insertion alone does not solve blocked solder access. If no, revise the route or placement, or use a larger board with more spacing.',componentIds:[pl.componentId],wireIds:[w.id],boardId:g.board.id,point:pt});
      }
    }
  }
  for(let i=0;i<p.wires.length;i++)for(let j=i+1;j<p.wires.length;j++){
    const a=p.wires[i],b=p.wires[j];
    const anchors=(w:PhysicalWire)=>[jointKey(w.start),...(w.end.kind==='connected'?[jointKey(w.end.anchor)]:[])];
    if(anchors(a).some(k=>anchors(b).includes(k)))continue;
    let best=Infinity,point:Vec3=a.points[0];
    for(let u=0;u+1<a.points.length;u++)for(let v=0;v+1<b.points.length;v++){
      const gap=closestSegmentDistance(a.points[u],a.points[u+1],b.points[v],b.points[v+1])-(a.diameterMm+b.diameterMm)/2;
      if(gap<best){best=gap;point=a.points[u];}
    }
    if(best<1.5)questions.push({id:`wire-access:${[a.id,b.id].sort().join(':')}`,kind:'wire-access',
      title:`Insertion clearance: wires ${i+1} and ${j+1}`,
      explanation:`Modeled outside-surface separation is approximately ${mm(best)} mm. Can you insert the later pre-bent wire without trapping or damaging the earlier wire? Layers normally run low to high; shared-hole groups may span heights. A positive gap does not establish tool or insertion access. If no, revise the route or spacing.`,
      componentIds:[],wireIds:[a.id,b.id],point});
  }
  return questions;
}
const refs=(componentIds:string[]=[],wireIds:string[]=[])=>({componentIds,wireIds});
export function makeGuide(p:ProjectDocument,state:BuildGuideState,obstacles:readonly GuideObstacle[]=[]):GuidePlan {
  const boards=assemblyBoards(p),joints=guideJoints(p),questions=accessQuestions(p,obstacles),blockers:string[]=[];
  for(const joint of joints)if(joint.ends.length+joint.pins.length>1)questions.push({id:`fit:${joint.key}`,kind:'fit',...joint,
    title:`Shared hole: ${boards.find(b=>b.id===joint.boardId)?.name}, column ${joint.column+1}, row ${joint.row+1}`,
    explanation:`${joint.ends.length} wire ends and ${joint.pins.length} component pins share this ${mm((boards.find(b=>b.id===joint.boardId)?.definition.holeRadiusMm??0)*2)} mm hole. Verify the actual stripped conductors and pins fit together. Insulated outside diameter and footprint drill sizes do not establish metal bundle diameter. Twist only ends entering from the same face.`});
  const findings=[...questions];
  const accessFindings=state.started&&state.reviewedAccessFindings?state.reviewedAccessFindings:findings.filter(q=>q.kind==='access');
  const combine=(id:string,kind:GuideQuestion['kind'],title:string,explanation:string,items:GuideQuestion[]):GuideQuestion=>({
    id,kind,title,explanation,componentIds:[...new Set(items.flatMap(q=>q.componentIds))],wireIds:[...new Set(items.flatMap(q=>q.wireIds))]});
  questions.splice(0,questions.length,
    combine('review:orientation','mounting','1. Check component placement and orientation',
      'Look over both faces of the board. Check component orientation, pin 1 and polarity against the corner dot, including parts mounted underneath. Confirm that the overall placement makes sense before building.',findings.filter(q=>q.kind==='mounting')),
    combine('review:access','fit','2. Double-check wiring and assembly access',
      'Highlighted wires and parts mark areas to inspect: wires under components, close wire crossings, soldering access and shared holes. These are possible difficulties, not confirmed faults. Rotate the board and decide whether you can insert, twist and solder the connections. If space is too tight, reroute, reposition parts or use a larger board.',findings.filter(q=>q.kind!=='mounting')));
  if(state.started&&state.reviewedQuestions?.every(q=>q.id.startsWith('review:')))
    questions.splice(0,questions.length,...state.reviewedQuestions);
  for(const q of questions){const answer=state.answers[q.id];if(!answer||answer==='unsure')blockers.push(q.title);else if(answer==='no')blockers.push(`Revise the design: ${q.title}`);}
  for(const c of p.kicad?.components??[])if(!(p.placements??[]).some(pl=>pl.componentId===c.id))blockers.push(`${c.reference} is not placed.`);
  for(const pl of p.placements??[]){const g=placementGeometry(p,pl);if(!g)blockers.push(`Missing footprint for ${pl.componentId}.`);else if(isStagedOffBoard(g.board.definition,pl,g.footprint))blockers.push(`${g.component.reference} is staged off-board.`);}
  for(const junction of p.junctions??[])if(junction.kind==='solderedTap')blockers.push('Free-standing solder taps require a custom assembly sequence; revise this junction before using the generated guide.');
  for(const pl of p.placements??[]){const g=placementGeometry(p,pl);if(!g)continue;
    const leads=componentLeadAttachments(g.board.definition,pl,g.footprint);
    if(!leads.length||leads.length<g.footprint.pads.filter(pad=>pad.kind==='thru_hole').length)
      blockers.push(`${g.component.reference}: not all component leads have verified board-hole attachments.`);
  }
  for(const w of p.wires){
    if(w.end.kind==='open')blockers.push(`Wire ${p.wires.indexOf(w)+1} has an open end.`);
    if(!(w.solderBridgeStart&&w.points.length===2)){
      const a=state.allowances[w.id],prep=prepareWire(w,a);
      if(a&&w.construction!=='bareWire'&&(a.stripStartMm+a.stripEndMm>prep.cutMm||a.stripStartMm<a.startMm||a.stripEndMm<a.endMm))blockers.push(`Invalid strip / tail lengths for wire ${p.wires.indexOf(w)+1}.`);
    }
  }
  const slides:GuideSlide[]=[];
  const sub=(id:string,title:string,detail:string,kind:GuideSubstep['kind'],r:Partial<GuideSubstep>={},requires:string[]=[]):GuideSubstep=>({id,title,detail,kind,...refs(),...r,requires});
  // Reference-dot marking belongs to the preparation wizard, before physical assembly begins.
  // Do not duplicate that user action as an ordinary assembly slide.
  // Union wires sharing holes, so every participating end is prepared before twisting/insertion.
  const parent=new Map(p.wires.map(w=>[w.id,w.id]));
  const root=(id:string):string=>{const r=parent.get(id)!;return r===id?id:root(r);};
  for(const j of joints)for(const id of j.wireIds.slice(1))parent.set(root(id),root(j.wireIds[0]));
  const groups=new Map<string,PhysicalWire[]>();for(const w of p.wires){const key=root(w.id);groups.set(key,[...(groups.get(key)??[]),w]);}
  const groupList=[...groups.values()].map(ws=>ws.sort((a,b)=>a.id.localeCompare(b.id)));
  const height=(w:PhysicalWire)=>Math.max(...w.points.map(pt=>w.start.face==='top'?Math.max(0,pt[1]):Math.max(0,-pt[1]-(boards.find(b=>b.id===w.start.boardId)?.definition.thicknessMm??0))));
  groupList.sort((a,b)=>Number(!a.every(w=>w.solderBridgeStart&&w.points.length===2))-Number(!b.every(w=>w.solderBridgeStart&&w.points.length===2))||Math.max(...a.map(height))-Math.max(...b.map(height))||a[0].id.localeCompare(b[0].id));
  const levels=[...new Set(p.wires.filter(w=>!(w.solderBridgeStart&&w.points.length===2)).map(w=>Math.round(height(w)*100)/100))].sort((a,b)=>a-b);
  // A potential under-component access conflict schedules the relevant wires first.
  // There is no global option or unexplained checkbox for this physical dependency.
  const early=new Set(groupList.filter(ws=>accessFindings.some(q=>q.wireIds.some(id=>ws.some(w=>w.id===id)))).map(ws=>ws[0].id));
  const inserted=new Map<string,string>();
  const electrical=electricalForProject(p);
  const makeGroup=(ws:PhysicalWire[]):GuideSlide[]=>{
    const gid=ws[0].id,ids=ws.map(w=>w.id),groupEarly=early.has(gid);
    const members=ws.map(w=>{
      const n=p.wires.indexOf(w)+1,prefix='wire:'+w.id,prep=prepareWire(w,state.allowances[w.id]);
      const ref={...refs([], [w.id]),boardId:w.start.boardId,point:w.points[0]};
      const steps:GuideSubstep[]=[];
      if(!(w.solderBridgeStart&&w.points.length===2)){
        steps.push(sub(prefix+':cut','Cut '+mm(prep.cutMm)+' mm',
          'Cut '+mm(prep.cutMm)+' mm of the indicated conductor, including the fitting allowances. The measured length is shown by extension and dimension lines.','cut',ref));
        if(w.construction!=='bareWire')steps.push(sub(prefix+':strip','Strip both ends',
          'Remove '+mm(prep.startStripMm)+' mm of insulation at the start and '+mm(prep.endStripMm)+' mm at the other end. Display exposed copper, not endpoint markers.',
          'strip',ref,[prefix+':cut']));
        steps.push(sub(prefix+':mark','Mark the reference end with a Sharpie',
          'Mark one end only. All subsequent distances are measured from this end.','mark',ref,
          [w.construction==='bareWire'?prefix+':cut':prefix+':strip']));
        prep.bends.forEach((bend,i)=>steps.push(sub(prefix+':bend:'+i,'Bend '+(i+1)+' · '+mm(bend.angleDeg)+'°',
          'Measure '+mm(bend.atMm)+' mm from the marked end and bend '+mm(bend.angleDeg)+'°. Follow the animated conductor in its bending plane.',
          'bend',{...ref,point:bend.point,bendIndex:i},[i?prefix+':bend:'+(i-1):prefix+':mark'])));
      }
      const level=height(w);
      return {id:prefix,title:wireConnectionTitle(p,w,n,electrical),
        phase:groupEarly?'Before components':w.solderBridgeStart&&w.points.length===2?'Solder bridge':
          'Wiring · level '+(levels.indexOf(Math.round(level*100)/100)+1),
        substeps:steps} as GuideSlide;
    });
    const owner=members.at(-1)!;
    const ready=members.flatMap(s=>s.substeps.map(t=>t.id));
    for(const j of joints.filter(j=>j.wireIds.some(id=>ids.includes(id))))
      for(const face of ['top','bottom'] as const){
        const ends=j.ends.filter(e=>ids.includes(e.wireId)&&e.face===face&&
          !p.wires.some(w=>w.id===e.wireId&&w.solderBridgeStart&&w.points.length===2));
        if(ends.length<2)continue;
        owner.substeps.push(sub('twist:'+j.key+':'+face,
          'Twist shared conductor ends',
          'Bring the '+ends.length+' conductor ends entering this shared hole from the '+
            (face==='top'?'component':'solder')+' face together before fitting. Do not solder until all required pins and wires are in position.',
          'twist',j,ready));
      }
    const bridges=ws.every(w=>w.solderBridgeStart&&w.points.length===2),insert='insert:'+gid;
    owner.substeps.push(sub(insert,bridges?'Position the shared solder bridges':
      ws.length>1?'Insert the prepared shared-hole wires':'Insert this wire on the board',
      (groupEarly?'Place these conductors before obstructing components. ':'')+
      'Use the physical holes and highlighted route. Keep shared joints unsoldered until their illustrated solder substep.',
      'insert',{...refs([],ids),point:ws[0].points[0],boardId:ws[0].start.boardId},
      members.flatMap(s=>s.substeps.map(t=>t.id))));
    ids.forEach(id=>inserted.set(id,insert));
    return members;
  };
  const wireSlides=groupList.flatMap(makeGroup);
  slides.push(...wireSlides.filter(s=>s.phase==='Before components'));
  for(const pl of p.placements??[]){const g=placementGeometry(p,pl);if(!g)continue;
    const c=pl.anchorHole.column,r=pl.anchorHole.row,pin1=g.pads.find(p=>p.number==='1'),first=g.pads.find(p=>p.number===g.footprint.anchorPad);
    const orientation=(pin1??first);const pinLocal=orientation?worldToBoardXZ(g.board,orientation.point[0],orientation.point[2]):null;
    const nearest=g.pads.slice().sort((a,b)=>distance(a.point,boardDot(g.board))-distance(b.point,boardDot(g.board)))[0];
    const wait=joints.filter(j=>j.componentIds.includes(pl.componentId)&&j.wireIds.length).flatMap(j=>j.pins.filter(pin=>pin.componentId===pl.componentId).map(pin=>pin.pin));
    slides.push({id:`part:${pl.componentId}`,title:`Place ${g.component.reference} · ${g.component.value}`,phase:'Components',substeps:[sub(`place:${pl.componentId}`,`Place on the ${pl.side==='top'?'component':'solder'} face`,
      `Anchor: ${c} holes (${mm(c*g.board.definition.pitchMm)} mm) across and ${r} holes (${mm(r*g.board.definition.pitchMm)} mm) forward from the first hole beside the dot. ${orientation&&pinLocal?`Pin ${orientation.number} is highlighted; pin ${nearest?.number} is nearest the dot. Verify the real part’s pin numbering and polarity.`:'Pin orientation is unavailable: verify the real component before assembly.'} ${pl.freePositionMm?'This placement has a free offset: follow the exact dimension lines rather than its nominal hole address. ':''}${wait.length?`Pins ${[...new Set(wait)].join(', ')} share holes with wires and will be soldered in a later illustrated step.`:'Solder each pin only when its illustrated joint step appears.'}`, 'place', {...refs([pl.componentId]),boardId:g.board.id,point:g.anchor},wireSlides.filter(s=>s.phase==='Before components').flatMap(s=>s.substeps.filter(t=>t.kind==='insert').map(t=>t.id)))]});
  }
  slides.push(...wireSlides.filter(s=>s.phase!=='Before components'));
  // Soldering is a substep of the latest task that made the joint ready, never a standalone slide.
  // A single board-flip substep is reused for the joints completed within that task.
  for(const j of joints){
    const requires=[...j.componentIds.map(id=>`place:${id}`),...new Set(j.wireIds.map(id=>inserted.get(id)!).filter(Boolean))];
    const after=Math.max(0,...requires.map(id=>slides.findIndex(s=>s.substeps.some(t=>t.id===id))));
    const owner=slides[after];if(!owner)continue;
    const board=boards.find(b=>b.id===j.boardId);
    const pinSide=j.pins.length?(p.placements??[]).find(pl=>pl.componentId===j.pins[0].componentId)?.side:undefined;
    const entrySide=pinSide??j.ends[0]?.face??'top';
    const targetFace=entrySide==='top'?'bottom':'top';
    const point=j.point?[j.point[0],targetFace==='bottom'?-(board?.definition.thicknessMm??1.6)-.35:.35,j.point[2]] as Vec3:undefined;
    const jointRef={...j,point,targetFace};
    const flipId=`flip:${owner.id}:${targetFace}`;
    if(!owner.substeps.some(s=>s.id===flipId))owner.substeps.push(sub(flipId,'Turn the board to the solder face',
      'Rotate the real board to expose the '+(targetFace==='bottom'?'bottom':'top')+' solder pads. The dot remains on the original component face. Watch the actual assembly rotate, then locate the highlighted joint.',
      'flip',jointRef,requires));
    owner.substeps.push(sub(`solder:${j.key}`,`Solder C${j.column+1}, R${j.row+1}`,
      `All ${j.wireIds.length} wires and ${j.pins.length} component pins must be inserted first. The highlighted hole is on the ${targetFace==='bottom'?'bottom':'top'} face. ${j.pins.map(pin=>`${p.kicad?.components.find(c=>c.id===pin.componentId)?.reference??pin.componentId} pin ${pin.pin}`).join(', ')}. Solder this joint and inspect for unintended bridges.`,
      'solder',jointRef,[...requires,flipId]));
  }
  slides.push({id:'inspection',title:'Inspect before powering',phase:'Final inspection',substeps:[sub('inspect','Inspect both faces',
    'Compare the physical board with the complete 3D assembly. Check every joint, unintended bridges, pin orientation and polarity. Verify connections and shorts with appropriate unpowered continuity checks before connecting power. The guide is not a guarantee of electrical correctness.', 'inspect',{},slides.flatMap(s=>s.substeps.map(t=>t.id)))]});
  return {slides,questions,accessFindings,joints,blockers};
}
export function toggleCompletion(completed:string[],step:GuideSubstep,plan:GuidePlan):string[]{
  const set=new Set(completed);
  if(!set.has(step.id)){if(step.requires.some(id=>!set.has(id)))return completed;set.add(step.id);}
  else{set.delete(step.id);let changed=true;while(changed){changed=false;for(const s of plan.slides.flatMap(s=>s.substeps))if(set.has(s.id)&&s.requires.some(id=>!set.has(id))){set.delete(s.id);changed=true;}}}
  return [...set];
}
