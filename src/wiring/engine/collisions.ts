import type {PhysicalWire} from '../model/wire';
import type {Vec3} from '../../domain/geometry';
import {closestSegmentDistance,equal,orthogonal,EPS} from './geometry';

export interface RouteCollision {
  code:'degenerate'|'diagonal'|'self-contact'|'other-wire';
  index:number;
  otherWireId?:string;
}
/** Pure conductor clearance. Intended electrical contacts are represented
 * explicitly elsewhere, not inferred from crossed cylinders. */
export function validateConductorGeometry(
  wire:PhysicalWire,
  otherWires:readonly PhysicalWire[],
  clearanceMm=.1,
):RouteCollision[] {
  const errors:RouteCollision[]=[];
  const points=wire.points;
  for(let i=0;i<points.length-1;i++){
    const a=points[i],b=points[i+1];
    if(equal(a,b)){errors.push({code:'degenerate',index:i});continue;}
    if(!orthogonal(a,b)){errors.push({code:'diagonal',index:i});continue;}
    for(let j=0;j<i-1;j++){
      if(!orthogonal(points[j],points[j+1]))continue;
      const dist=closestSegmentDistance(a,b,points[j],points[j+1]);
      if(dist<wire.diameterMm+clearanceMm-EPS)
        errors.push({code:'self-contact',index:i});
    }
    for(const other of otherWires){
      if(other.id===wire.id)continue;
      for(let j=0;j<other.points.length-1;j++){
        if(closestSegmentDistance(a,b,other.points[j],other.points[j+1])<
          (wire.diameterMm+other.diameterMm)/2+clearanceMm-EPS){
          errors.push({code:'other-wire',index:i,otherWireId:other.id});
          break;
        }
      }
    }
  }
  return errors;
}
