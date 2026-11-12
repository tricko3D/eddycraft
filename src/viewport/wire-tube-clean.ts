import * as THREE from 'three';
import type {WirePath} from '../domain/document';
import type {Vec3} from '../domain/geometry';
import {conductorSpans} from './wire-appearance';
import {roundedWireCurve,type TubeLook} from './wire-tube';
import {COPPER_WIRE_COLOR} from './copper-material';

export interface WireTubePart {geometry:THREE.BufferGeometry;metal:boolean}
type Range={start:number;end:number};
const RADIAL=32;
const Z=new THREE.Vector3(0,0,1);
const vertical=(a:Vec3,b:Vec3)=>
  Math.abs(a[0]-b[0])<1e-5&&Math.abs(a[2]-b[2])<1e-5&&Math.abs(a[1]-b[1])>1e-5;

/** Physical board-hole legs remain straight. Their tiny terminal elbows are
 * never smoothed into pinched TubeGeometry rings. */
export function terminalLeadLayout(wire:WirePath){
  const points=wire.points;
  const lengths=points.slice(1).map((p,i)=>
    Math.hypot(...p.map((n,k)=>n-points[i][k])));
  const total=lengths.reduce((sum,n)=>sum+n,0);
  const startLead=points.length>=2&&vertical(points[0],points[1]);
  const endLead=points.length>2&&vertical(points.at(-2)!,points.at(-1)!);
  const startTrim=startLead?lengths[0]:0;
  const endTrim=endLead?lengths.at(-1)!:0;
  const insulationStart=startTrim+
    (startLead?Math.min(.38,(lengths[1]??0)*.22):0);
  const insulationEnd=total-endTrim-
    (endLead?Math.min(.38,(lengths.at(-2)??0)*.22):0);
  return {lengths,total,startLead,endLead,startTrim,endTrim,
    insulationStart,insulationEnd};
}
function ranges(wire:WirePath,layout:ReturnType<typeof terminalLeadLayout>){
  const offsets=[0];
  for(const length of layout.lengths)offsets.push(offsets.at(-1)!+length);
  const insulated:Range[]=[];
  if(wire.construction!=='bareWire'){
    for(const span of conductorSpans(wire)){
      if(span.exposed)continue;
      const a=wire.points[span.segmentIndex],b=wire.points[span.segmentIndex+1];
      const length=layout.lengths[span.segmentIndex],offset=offsets[span.segmentIndex];
      const fraction=(p:Vec3)=>length<1e-7?0:Math.max(0,Math.min(1,
        ((p[0]-a[0])*(b[0]-a[0])+
         (p[1]-a[1])*(b[1]-a[1])+
         (p[2]-a[2])*(b[2]-a[2]))/(length*length)));
      const start=Math.max(layout.insulationStart,offset+length*fraction(span.start));
      const end=Math.min(layout.insulationEnd,offset+length*fraction(span.end));
      if(end-start>1e-4)insulated.push({start,end});
    }
  }
  insulated.sort((a,b)=>a.start-b.start);
  const merged:Range[]=[];
  for(const range of insulated){
    const prev=merged.at(-1);
    if(prev&&range.start<=prev.end+1e-4)prev.end=Math.max(prev.end,range.end);
    else merged.push({...range});
  }
  return {offsets,insulation:merged};
}
class Slice extends THREE.Curve<THREE.Vector3>{
  constructor(private readonly base:THREE.CurvePath<THREE.Vector3>,
    private readonly start:number,private readonly end:number){super();}
  override getPoint(t:number,target=new THREE.Vector3()){
    return target.copy(this.base.getPointAt(this.start+(this.end-this.start)*t));
  }
}
function solidColour(geometry:THREE.BufferGeometry,hex:string){
  const c=new THREE.Color(hex);
  const n=geometry.getAttribute('position').count;
  const rgb=new Float32Array(n*3);
  for(let i=0;i<n;i++){
    rgb[i*3]=c.r;rgb[i*3+1]=c.g;rgb[i*3+2]=c.b;
  }
  geometry.setAttribute('color',new THREE.BufferAttribute(rgb,3));
  return geometry;
}
function copperColour(look:TubeLook,segment:number){
  return look.selectedWhole||look.selectedSegments?.includes(segment)?'#3cbcff':
    look.constructionPreview?'#e7ce25':
    look.mismatch?'#f12333':COPPER_WIRE_COLOR;
}
function paint(geometry:THREE.TubeGeometry,
  from:number,to:number,offsets:number[],look:TubeLook,metal:boolean){
  const attr=geometry.getAttribute('position');
  const rings=attr.count/(RADIAL+1)-1;
  const rgb=new Float32Array(attr.count*3);
  const primary=new THREE.Color(look.primary);
  const copper=new THREE.Color(COPPER_WIRE_COLOR);
  const cyan=new THREE.Color('#3cbcff'),red=new THREE.Color('#f12333');
  const white=new THREE.Color('#fff'),yellow=new THREE.Color('#e7ce25');
  const black=new THREE.Color('#26292d');
  for(let ring=0;ring<=rings;ring++){
    const distance=from+(to-from)*ring/rings;
    let segment=0;
    while(segment<offsets.length-2&&distance>offsets[segment+1])segment++;
    const color=look.mismatch?(Math.floor(distance/1.2)%2?white:red):
      look.constructionPreview?(Math.floor(distance/1.5)%2?yellow:black):
      (look.selectedWhole||look.selectedSegments?.includes(segment))?cyan:
      metal?copper:primary;
    for(let j=0;j<=RADIAL;j++){
      const i=(ring*(RADIAL+1)+j)*3;
      rgb[i]=color.r;rgb[i+1]=color.g;rgb[i+2]=color.b;
    }
  }
  geometry.setAttribute('color',new THREE.BufferAttribute(rgb,3));
}
function surfaceAt(path:THREE.CurvePath<THREE.Vector3>,
  t:number,geometry:THREE.BufferGeometry,hex:string){
  const point=path.getPointAt(t),normal=path.getTangentAt(t).normalize();
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Z,normal));
  geometry.translate(point.x,point.y,point.z);
  return solidColour(geometry,hex);
}
function sleeveRim(path:THREE.CurvePath<THREE.Vector3>,
  t:number,inner:number,outer:number,hex:string){
  return surfaceAt(path,t,new THREE.RingGeometry(inner,outer,RADIAL),hex);
}
function copperCap(path:THREE.CurvePath<THREE.Vector3>,t:number,r:number,hex:string){
  return surfaceAt(path,t,new THREE.CircleGeometry(r,RADIAL),hex);
}
function straightCopperLead(a:Vec3,b:Vec3,r:number,hex:string):WireTubePart{
  const from=new THREE.Vector3(...a),to=new THREE.Vector3(...b);
  const direction=to.clone().sub(from);
  const geometry=new THREE.CylinderGeometry(r,r,direction.length(),RADIAL,1,false);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0,1,0),direction.normalize()));
  geometry.translate((from.x+to.x)/2,(from.y+to.y)/2,(from.z+to.z)/2);
  return {geometry:solidColour(geometry,hex),metal:true};
}
function copperElbow(point:Vec3,r:number,hex:string):WireTubePart{
  const geometry=new THREE.SphereGeometry(r,RADIAL,16);
  geometry.translate(point[0],point[1],point[2]);
  return {geometry:solidColour(geometry,hex),metal:true};
}
/** Render a smooth main conductor and separate truly straight, capped copper
 * downleads. The overlapping smooth elbow prevents open seams. The insulation
 * ends in a flat annulus on the straight run, before the terminal bend. */
export function buildCleanWireTube(wire:WirePath,look:TubeLook):WireTubePart[]{
  if(wire.points.length<2)return [];
  const layout=terminalLeadLayout(wire);
  if(layout.total<1e-6)return [];
  const outer=wire.diameterMm/2,inner=outer*.64;
  if(wire.points.length===2&&layout.startLead)
    return [straightCopperLead(wire.points[0],wire.points[1],inner,copperColour(look,0))];
  const middle=wire.points.slice(layout.startLead?1:0,layout.endLead?-1:undefined);
  const {offsets,insulation}=ranges(wire,layout);
  const parts:WireTubePart[]=[];
  const length=layout.total-layout.startTrim-layout.endTrim;
  if(middle.length>=2&&length>1e-6){
    const path=roundedWireCurve(middle);
    const segments=Math.min(480,Math.max(16,Math.ceil(length*3.2)+middle.length*8));
    const core=new THREE.TubeGeometry(path,segments,inner,RADIAL,false);
    paint(core,layout.startTrim,layout.total-layout.endTrim,offsets,look,true);
    parts.push({geometry:core,metal:true});
    if(!layout.startLead)parts.push({
      geometry:copperCap(path,0,inner,copperColour(look,0)),metal:true,
    });
    if(!layout.endLead)parts.push({
      geometry:copperCap(path,1,inner,copperColour(look,layout.lengths.length-1)),metal:true,
    });
    for(const interval of insulation){
      const first=(interval.start-layout.startTrim)/length;
      const last=(interval.end-layout.startTrim)/length;
      if(last-first<1e-5)continue;
      const section=new Slice(path,first,last);
      const sleeve=new THREE.TubeGeometry(section,
        Math.max(8,Math.ceil(segments*(last-first))),outer,RADIAL,false);
      paint(sleeve,interval.start,interval.end,offsets,look,false);
      parts.push({geometry:sleeve,metal:false});
      const endColor=look.selectedWhole?'#3cbcff':look.primary;
      parts.push({geometry:sleeveRim(path,first,inner,outer,endColor),metal:false});
      parts.push({geometry:sleeveRim(path,last,inner,outer,endColor),metal:false});
    }
  }
  if(layout.startLead){
    const hex=copperColour(look,0);
    parts.push(straightCopperLead(wire.points[0],wire.points[1],inner,hex));
    parts.push(copperElbow(wire.points[1],inner,hex));
  }
  if(layout.endLead){
    const n=wire.points.length-1,hex=copperColour(look,n-1);
    parts.push(straightCopperLead(wire.points[n-1],wire.points[n],inner,hex));
    parts.push(copperElbow(wire.points[n-1],inner,hex));
  }
  return parts;
}
