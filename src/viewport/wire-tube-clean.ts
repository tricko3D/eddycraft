import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type {WirePath} from '../domain/document';
import type {Vec3} from '../domain/geometry';
import {terminalLeadLayout} from '../wiring/engine/terminal-leads';
import {wireInsulationRanges} from '../wiring/engine/wire-appearance';
import {roundedWireCurve,type TubeLook} from './wire-tube';
import {COPPER_WIRE_COLOR} from './copper-material';

export interface WireTubePart {geometry:THREE.BufferGeometry;metal:boolean}
const RADIAL=32;
const Z=new THREE.Vector3(0,0,1);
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
export function buildCleanWireTube(wire:WirePath,look:TubeLook,sleeve?: readonly {start:number;end:number}[]):WireTubePart[]{
  if(wire.points.length<2)return [];
  const layout=terminalLeadLayout(wire);
  if(layout.total<1e-6)return [];
  const outer=wire.diameterMm/2,inner=outer*.64;
  if(wire.points.length===2&&layout.startLead)
    return [straightCopperLead(wire.points[0],wire.points[1],inner,copperColour(look,0))];
  const middle=wire.points.slice(layout.startLead?1:0,layout.endLead?-1:undefined);
  const {offsets}=layout;
  const insulation=sleeve?.map(({start,end})=>({start:Math.max(start,layout.startTrim),
    end:Math.min(end,layout.total-layout.endTrim)})) ?? wireInsulationRanges(wire,layout);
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

/**
 * Merge a wire's tube parts into at most one geometry per surface finish
 * (insulation and bare copper), so a wire draws with two calls instead of
 * one per tube, cap, rim, lead and elbow. Vertex colours carry the per-part
 * colouring, so the merged surface looks identical.
 *
 * Merged-away source geometries are disposed. If the parts of one finish
 * cannot be merged, they are returned unchanged.
 *
 * @returns Copper parts first, then insulation; never more than one per
 * finish unless merging failed.
 */
export function mergeWireTubeParts(parts:readonly WireTubePart[]):WireTubePart[]{
  const merged:WireTubePart[]=[];
  for(const metal of [true,false]){
    const group=parts.filter(part=>part.metal===metal);
    if(group.length<2){merged.push(...group);continue;}
    const geometry=mergeGeometries(group.map(part=>part.geometry));
    if(!geometry){merged.push(...group);continue;}
    group.forEach(part=>part.geometry.dispose());
    merged.push({geometry,metal});
  }
  return merged;
}
