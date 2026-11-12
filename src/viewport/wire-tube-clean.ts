import * as THREE from 'three';
import type {WirePath} from '../domain/document';
import {conductorSpans} from './wire-appearance';
import {roundedWireCurve,type TubeLook} from './wire-tube';

export interface WireTubePart {geometry:THREE.BufferGeometry;metal:boolean}
const RADIAL=16;
const UP=new THREE.Vector3(0,1,0),Z=new THREE.Vector3(0,0,1);
type Interval={start:number;end:number};

function ranges(wire:WirePath){
  const lengths=wire.points.slice(1).map((p,i)=>
    Math.hypot(...p.map((v,k)=>v-wire.points[i][k])));
  const offsets=[0];
  lengths.forEach(l=>offsets.push(offsets.at(-1)!+l));
  const clean:Interval[]=[];
  if(wire.construction!=='bareWire'){
    for(const span of conductorSpans(wire)){
      if(span.exposed)continue;
      const a=wire.points[span.segmentIndex],b=wire.points[span.segmentIndex+1];
      const length=lengths[span.segmentIndex],offset=offsets[span.segmentIndex];
      const fraction=(p:readonly number[])=>length<1e-7?0:Math.max(0,Math.min(1,
        ((p[0]-a[0])*(b[0]-a[0])+(p[1]-a[1])*(b[1]-a[1])+
          (p[2]-a[2])*(b[2]-a[2]))/(length*length)));
      const start=offset+length*fraction(span.start);
      const end=offset+length*fraction(span.end);
      if(end-start>1e-4)clean.push({start,end});
    }
  }
  clean.sort((a,b)=>a.start-b.start);
  const merged:Interval[]=[];
  for(const range of clean){
    const prev=merged.at(-1);
    if(prev&&range.start<prev.end+1e-4)prev.end=Math.max(prev.end,range.end);
    else merged.push({...range});
  }
  return {lengths,offsets,total:offsets.at(-1)??0,insulation:merged};
}
class Slice extends THREE.Curve<THREE.Vector3>{
  constructor(private readonly curve:THREE.CurvePath<THREE.Vector3>,
    private readonly start:number,private readonly end:number){super();}
  getPoint(t:number,target=new THREE.Vector3()):THREE.Vector3{
    return target.copy(this.curve.getPointAt(this.start+(this.end-this.start)*t));
  }
}
function paint(geometry:THREE.BufferGeometry,curve:THREE.Curve<THREE.Vector3>,
  from:number,to:number,look:TubeLook,offsets:number[],metal:boolean){
  const attr=geometry.getAttribute('position'),rgb=new Float32Array(attr.count*3);
  const center=new THREE.Vector3(),side=new THREE.Vector3(),radial=new THREE.Vector3();
  const primary=new THREE.Color(look.primary),secondary=new THREE.Color(look.secondary??look.primary);
  const copper=new THREE.Color('#C7894B'),black=new THREE.Color('#26292d');
  const yellow=new THREE.Color('#e7ce25'),red=new THREE.Color('#f12333'),white=new THREE.Color('#fff');
  const cyan=new THREE.Color('#3cbcff');
  const rings=geometry instanceof THREE.TubeGeometry
    ?attr.count/(RADIAL+1)-1:0;
  for(let i=0;i<attr.count;i++){
    const u=rings>0?Math.floor(i/(RADIAL+1))/rings:0;
    const dist=from+(to-from)*u;
    const tangent=curve.getTangentAt(u).normalize();
    center.copy(curve.getPointAt(u));
    radial.set(attr.getX(i),attr.getY(i),attr.getZ(i)).sub(center);
    side.crossVectors(tangent,Math.abs(tangent.dot(UP))>.97?Z:UP).normalize();
    let seg=0;
    while(seg<offsets.length-2&&dist>offsets[seg+1])seg++;
    const c=look.mismatch?Math.floor(dist/1.2)%2?white:red:
      look.constructionPreview?Math.floor(dist/1.5)%2?yellow:black:
      (look.selectedWhole||look.selectedSegments?.includes(seg))?cyan:
      metal?copper:radial.dot(side)>0?secondary:primary;
    rgb[i*3]=c.r;rgb[i*3+1]=c.g;rgb[i*3+2]=c.b;
  }
  geometry.setAttribute('color',new THREE.BufferAttribute(rgb,3));
}
function rim(curve:THREE.CurvePath<THREE.Vector3>,t:number,inner:number,outer:number,
  primary:string):THREE.BufferGeometry{
  const geometry=new THREE.RingGeometry(inner,outer,RADIAL);
  const normal=curve.getTangentAt(t).normalize(),point=curve.getPointAt(t);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Z,normal));
  geometry.translate(point.x,point.y,point.z);
  const c=new THREE.Color(primary),arr=new Float32Array(geometry.getAttribute('position').count*3);
  for(let i=0;i<arr.length;i+=3){arr[i]=c.r;arr[i+1]=c.g;arr[i+2]=c.b;}
  geometry.setAttribute('color',new THREE.BufferAttribute(arr,3));
  return geometry;
}
function coreCap(curve:THREE.CurvePath<THREE.Vector3>,t:number,r:number){
  const geo=new THREE.CircleGeometry(r,RADIAL);
  const point=curve.getPointAt(t),normal=curve.getTangentAt(t).normalize();
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Z,normal));
  geo.translate(point.x,point.y,point.z);
  const c=new THREE.Color('#C7894B'),arr=new Float32Array(geo.getAttribute('position').count*3);
  for(let i=0;i<arr.length;i+=3){arr[i]=c.r;arr[i+1]=c.g;arr[i+2]=c.b;}
  geo.setAttribute('color',new THREE.BufferAttribute(arr,3));
  return geo;
}
/** Copper runs continuously beneath individually terminated, flat-cut insulation
 * sleeves. Stored electrical paths and segment picking remain unchanged. */
export function buildCleanWireTube(wire:WirePath,look:TubeLook):WireTubePart[]{
  const {offsets,total,insulation}=ranges(wire);
  if(wire.points.length<2||total<1e-6)return [];
  const curve=roundedWireCurve(wire.points);
  const segmentCount=Math.min(320,Math.max(12,Math.ceil(total*1.8)+wire.points.length*5));
  const outer=wire.diameterMm/2,inner=outer*.64;
  const parts:WireTubePart[]=[];
  const core=new THREE.TubeGeometry(curve,segmentCount,inner,RADIAL,false);
  paint(core,curve,0,total,look,offsets,true);
  parts.push({geometry:core,metal:true});
  for(const {start,end} of insulation){
    const first=start/total,last=end/total;
    const slice=new Slice(curve,first,last);
    const steps=Math.max(4,Math.ceil(segmentCount*(last-first)));
    const shell=new THREE.TubeGeometry(slice,steps,outer,RADIAL,false);
    paint(shell,slice,start,end,look,offsets,false);
    parts.push({geometry:shell,metal:false});
    parts.push({geometry:rim(curve,first,inner,outer,look.primary),metal:false});
    parts.push({geometry:rim(curve,last,inner,outer,look.primary),metal:false});
  }
  parts.push({geometry:coreCap(curve,0,inner),metal:true});
  parts.push({geometry:coreCap(curve,1,inner),metal:true});
  return parts;
}
