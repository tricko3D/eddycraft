import * as THREE from 'three';
import type {Vec3} from '../domain/geometry';

/** Rendering-only rounded polyline, preserving the exact stored endpoints. */
export function roundedWireCurve(points:readonly Vec3[]):THREE.CurvePath<THREE.Vector3>{
  const path=new THREE.CurvePath<THREE.Vector3>();
  if(points.length<2)return path;
  const vertices=points.map(p=>new THREE.Vector3(...p));
  let last=vertices[0];
  const line=(to:THREE.Vector3)=>{
    if(last.distanceToSquared(to)>1e-9)path.add(new THREE.LineCurve3(last,to));
    last=to;
  };
  for(let i=1;i<vertices.length-1;i++){
    const a=vertices[i-1],corner=vertices[i],b=vertices[i+1];
    const inLength=corner.distanceTo(a),outLength=corner.distanceTo(b);
    if(inLength<1e-5||outLength<1e-5){line(corner);continue;}
    const into=a.clone().sub(corner).normalize();
    const away=b.clone().sub(corner).normalize();
    if(Math.abs(into.dot(away))>.995){line(corner);continue;}
    const inset=Math.min(.6,inLength*.23,outLength*.23);
    const entry=corner.clone().addScaledVector(into,inset);
    const exit=corner.clone().addScaledVector(away,inset);
    line(entry);
    path.add(new THREE.QuadraticBezierCurve3(entry,corner,exit));
    last=exit;
  }
  line(vertices.at(-1)!);
  return path;
}
export interface TubeLook{
  primary:string;mismatch?:boolean;
  selectedSegments?:readonly number[];selectedWhole?:boolean;
  constructionPreview?:boolean;
}
