import type {ProjectDocument} from '../../domain/document';
import type {PhysicalWire} from '../model/wire';
import type {Vec3} from '../../domain/geometry';
import {EPS,equal,simplify} from './geometry';

/** Redundant collinear vertices remain editable until the user explicitly
 * chooses Save & Merge All. They are not physical bends or solder contacts. */
export interface RedundantWireVertex {
  wireId:string;
  vertexIndex:number;
  point:Vec3;
}

export function isRedundantWireVertex(wire:PhysicalWire,index:number):boolean {
  if(index<=0||index>=wire.points.length-1)return false;
  const a=wire.points[index-1],b=wire.points[index],c=wire.points[index+1];
  if(equal(a,b)||equal(b,c))return false;
  const ab:[number,number,number]=[b[0]-a[0],b[1]-a[1],b[2]-a[2]];
  const bc:[number,number,number]=[c[0]-b[0],c[1]-b[1],c[2]-b[2]];
  const axis=ab.findIndex(v=>Math.abs(v)>EPS);
  return axis!==-1&&ab.filter(v=>Math.abs(v)>EPS).length===1&&
    bc.filter(v=>Math.abs(v)>EPS).length===1&&
    Math.abs(bc[axis])>EPS&&ab[axis]*bc[axis]>0;
}

export function redundantWireVertices(document:ProjectDocument):RedundantWireVertex[] {
  const result:RedundantWireVertex[]=[];
  for(const wire of document.wires){
    for(let index=1;index<wire.points.length-1;index++){
      if(isRedundantWireVertex(wire,index))
        result.push({wireId:wire.id,vertexIndex:index,point:wire.points[index]});
    }
  }
  return result;
}

/** Simplify *only* wires with redundant points, leaving all ordinary route
 * references, anchor IDs, solder junctions and true corners unchanged. */
export function mergeRedundantWireVertices(document:ProjectDocument):ProjectDocument {
  let changed=false;
  const wires=document.wires.map(wire=>{
    if(!wire.points.some((_,i)=>isRedundantWireVertex(wire,i)))return wire;
    const points=simplify(wire.points);
    if(points.length===wire.points.length)return wire;
    changed=true;
    return {...wire,points};
  });
  return changed?{...document,wires}:document;
}
