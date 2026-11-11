import * as THREE from 'three';
import type {BoardDefinition,ComponentPlacement,PhysicalFootprint,PhysicalModel} from '../domain/document';
import {pinTrimColumns,trimmedObstacleBoxes,type TrimBox} from '../domain/pin-trimming';
import type {ModelRecord} from './model-assets';

const obstacleBounds=new WeakMap<THREE.BufferGeometry,readonly TrimBox[]>();
const records=new WeakMap<ModelRecord,WeakMap<PhysicalFootprint,Map<string,ModelRecord>>>();
export const pinTrimObstacleBounds=(geometry:THREE.BufferGeometry)=>obstacleBounds.get(geometry);
export function modelPartMatrix(model:PhysicalModel):THREE.Matrix4 {
  const r=Math.PI/180;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(model.offsetMm[0],model.offsetMm[2],model.offsetMm[1]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(
      model.rotationDeg[0]*r,-model.rotationDeg[2]*r,model.rotationDeg[1]*r)),
    new THREE.Vector3(model.scale[0]*1000,model.scale[2]*1000,model.scale[1]*1000));
}
type Vertex={point:THREE.Vector3;attributes:number[][]};
const coordinate=(p:THREE.Vector3,axis:number)=>axis===0?p.x:axis===1?p.y:p.z;
function clip(poly:Vertex[],axis:number,value:number,greater:boolean):Vertex[]{
  if(!poly.length)return [];
  const result:Vertex[]=[];
  const signed=(v:Vertex)=>(coordinate(v.point,axis)-value)*(greater?1:-1);
  let previous=poly.at(-1)!,a=signed(previous);
  for(const current of poly){
    const b=signed(current);
    if((a>=0)!==(b>=0)){
      const t=a/(a-b);
      result.push({point:previous.point.clone().lerp(current.point,t),
        attributes:previous.attributes.map((values,k)=>values.map((v,j)=>
          v+(current.attributes[k][j]-v)*t))});
    }
    if(b>=0)result.push(current);
    previous=current;a=b;
  }
  return result;
}
function outside(poly:Vertex[],box:TrimBox):Vertex[][]{
  let inside=poly;
  const result:Vertex[][]=[];
  for(const axis of [0,1,2]){
    for(const [bound,greater] of [[box.min[axis],true],[box.max[axis],false]] as const){
      if(!Number.isFinite(bound))continue;
      const piece=clip(inside,axis,bound,!greater);
      if(piece.length>=3)result.push(piece);
      inside=clip(inside,axis,bound,greater);
      if(inside.length<3)return result;
    }
  }
  return result;
}
/** Clip triangles, not whole objects. Vertex attributes and material groups
 * survive, so a GLB combining a body and several pins is supported. Cut faces
 * are inside the substrate and intentionally need no decorative cap. */
export function trimPinGeometry(source:THREE.BufferGeometry,toFootprint:THREE.Matrix4,
  cuts:readonly TrimBox[]):THREE.BufferGeometry {
  if(!cuts.length||!source.getAttribute('position'))return source;
  if(!source.boundingBox)source.computeBoundingBox();
  const bounds=source.boundingBox!.clone().applyMatrix4(toFootprint);
  const relevant=cuts.filter(c=>c.min.every((v,k)=>v<coordinate(bounds.max,k))&&
    c.max.every((v,k)=>v>coordinate(bounds.min,k)));
  if(!relevant.length)return source;
  const names=Object.keys(source.attributes);
  const attrs=names.map(name=>source.getAttribute(name));
  const output=names.map(()=>[] as number[]);
  const index=source.getIndex(),count=index?.count??attrs[names.indexOf('position')].count;
  const inverse=toFootprint.clone().invert();
  const geometry=new THREE.BufferGeometry();
  const pos=source.getAttribute('position');
  let vertices=0;
  for(let i=0;i+2<count;i+=3){
    const material=source.groups.find(g=>i>=g.start&&i<g.start+g.count)?.materialIndex??0;
    const triangle=Array.from({length:3},(_,j):Vertex=>{
      const n=index?index.getX(i+j):i+j;
      return {point:new THREE.Vector3().fromBufferAttribute(pos,n).applyMatrix4(toFootprint),
        attributes:attrs.map(attr=>Array.from({length:attr.itemSize},(_,k)=>attr.getComponent(n,k)))};
    });
    let pieces=[triangle];
    for(const cut of relevant){
      pieces=pieces.flatMap(poly=>{
        // Avoid splitting polygons which never enter the cut volume.
        if([0,1,2].some(k=>poly.every(v=>coordinate(v.point,k)<=cut.min[k])||
          poly.every(v=>coordinate(v.point,k)>=cut.max[k])))return [poly];
        return outside(poly,cut);
      });
    }
    const start=vertices;
    for(const poly of pieces)for(let j=1;j+1<poly.length;j++){
      const tri=[poly[0],poly[j],poly[j+1]];
      const cross=new THREE.Vector3().subVectors(tri[1].point,tri[0].point)
        .cross(new THREE.Vector3().subVectors(tri[2].point,tri[0].point));
      if(cross.lengthSq()<1e-20)continue;
      for(const vertex of tri){
        const point=vertex.point.clone().applyMatrix4(inverse);
        for(let a=0;a<names.length;a++)output[a].push(...(names[a]==='position'
          ?point.toArray():vertex.attributes[a]));
        vertices++;
      }
    }
    if(vertices>start){
      const last=geometry.groups.at(-1);
      if(last&&last.materialIndex===material)last.count+=vertices-start;
      else geometry.addGroup(start,vertices-start,material);
    }
  }
  names.forEach((name,i)=>geometry.setAttribute(name,
    new THREE.Float32BufferAttribute(output[i],attrs[i].itemSize)));
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  obstacleBounds.set(geometry,trimmedObstacleBoxes({min:bounds.min.toArray(),max:bounds.max.toArray()},relevant));
  return geometry;
}

/** Shared derived assembly resource. Cached by eligible pad set and thickness,
 * independent of translation/rotation, so dragging does not retessellate pins.
 * Original GLB scenes, geometry, materials and standalone model previews stay intact. */
export function trimmedComponentRecord(record:ModelRecord|undefined,footprint:PhysicalFootprint|undefined,
  board:BoardDefinition,placement:ComponentPlacement):ModelRecord|undefined {
  if(!record||!footprint||!record.parts.length)return record;
  const cuts=pinTrimColumns(board,placement,footprint);
  if(!cuts.length)return record;
  let byFootprint=records.get(record);
  if(!byFootprint){byFootprint=new WeakMap();records.set(record,byFootprint);}
  let variants=byFootprint.get(footprint);
  if(!variants){variants=new Map();byFootprint.set(footprint,variants);}
  const key=JSON.stringify(cuts);
  const cached=variants.get(key);if(cached)return cached;
  const parts=record.parts.map(part=>{
    const model=footprint.models[part.index];if(!model)return part;
    const scene=part.scene.clone(true);
    scene.updateMatrixWorld(true);
    const matrix=modelPartMatrix(model);
    scene.traverse(node=>{
      if(!(node instanceof THREE.Mesh)||!(node.geometry instanceof THREE.BufferGeometry))return;
      node.geometry=trimPinGeometry(node.geometry,matrix.clone().multiply(node.matrixWorld),cuts);
    });
    return {...part,scene};
  });
  const result={...record,parts};variants.set(key,result);return result;
}
