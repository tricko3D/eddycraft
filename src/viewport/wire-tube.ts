import * as THREE from 'three';
import type {WirePath} from '../domain/document';
import type {Vec3} from '../domain/geometry';
import {conductorSpans} from './wire-appearance';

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
  primary:string;secondary?:string;mismatch?:boolean;
  selectedSegments?:readonly number[];selectedWhole?:boolean;
  constructionPreview?:boolean;
}
/** Single continuous tube. Its colours map onto original segments without
 * changing electrical geometry, stripping intervals or picking positions.
 * The two-colour split uses the lateral vector across the wire rather than
 * a top/bottom band that becomes invisible against the circuit board. */
export function buildWireTubeGeometry(wire:WirePath,look:TubeLook):THREE.TubeGeometry|null{
  if(wire.points.length<2)return null;
  const points=wire.points;
  const lengths=points.slice(1).map((p,i)=>Math.hypot(
    p[0]-points[i][0],p[1]-points[i][1],p[2]-points[i][2]));
  const total=lengths.reduce((a,b)=>a+b,0);
  if(total<1e-5)return null;
  const path=roundedWireCurve(points);
  const tubularSegments=Math.min(320,Math.max(12,Math.ceil(total*1.5)+(points.length-2)*6));
  const radialSegments=16;
  const geometry=new THREE.TubeGeometry(path,tubularSegments,wire.diameterMm/2,radialSegments,false);
  const positions=geometry.getAttribute('position');
  const rgb=new Float32Array(positions.count*3);
  const primary=new THREE.Color(look.primary),secondary=look.secondary?new THREE.Color(look.secondary):null;
  const copper=new THREE.Color('#D79A60'),highlight=new THREE.Color('#3cbcff');
  const red=new THREE.Color('#F22536'),white=new THREE.Color('#ffffff');
  const cumulative=[0];
  for(const length of lengths)cumulative.push(cumulative.at(-1)!+length);
  const exposure=conductorSpans(wire).filter(s=>s.exposed).map(span=>{
    const a=points[span.segmentIndex],b=points[span.segmentIndex+1];
    const length=lengths[span.segmentIndex];
    const ratio=(p:Vec3)=>length<1e-6?0:Math.max(0,Math.min(1,
      ((p[0]-a[0])*(b[0]-a[0])+(p[1]-a[1])*(b[1]-a[1])+
      (p[2]-a[2])*(b[2]-a[2]))/(length*length)));
    return {start:cumulative[span.segmentIndex]+ratio(span.start)*length,
      end:cumulative[span.segmentIndex]+ratio(span.end)*length};
  });
  const selected=new Set(look.selectedSegments??[]);
  const centre=new THREE.Vector3(),radial=new THREE.Vector3(),side=new THREE.Vector3();
  const up=new THREE.Vector3(0,1,0),forward=new THREE.Vector3(0,0,1);
  for(let i=0;i<=tubularSegments;i++){
    const u=i/tubularSegments,distance=u*total;
    let segment=0;
    while(segment<lengths.length-1&&cumulative[segment+1]<distance)segment++;
    const bare=wire.construction==='bareWire'||exposure.some(interval=>
      distance>=interval.start-1e-5&&distance<=interval.end+1e-5);
    const picked=Boolean(look.selectedWhole||selected.has(segment));
    centre.copy(path.getPointAt(u));
    const tangent=path.getTangentAt(u).normalize();
    side.crossVectors(tangent,Math.abs(tangent.dot(up))>.97?forward:up).normalize();
    for(let j=0;j<=radialSegments;j++){
      const at=i*(radialSegments+1)+j;
      radial.set(positions.getX(at),positions.getY(at),positions.getZ(at)).sub(centre);
      // Exposed copper is narrower than insulated conductor, without a seam:
      // the same continuous tube contracts locally instead of spawning a new mesh.
      if(bare)positions.setXYZ(at,
        centre.x+radial.x*.64,centre.y+radial.y*.64,centre.z+radial.z*.64);
      let colour:THREE.Color;
      if(look.mismatch)colour=Math.floor(distance/1.2+j*7/radialSegments)%2?white:red;
      else if(picked)colour=highlight;
      else if(bare)colour=copper;
      else colour=secondary&&radial.dot(side)>0?secondary:primary;
      const offset=at*3;rgb[offset]=colour.r;rgb[offset+1]=colour.g;rgb[offset+2]=colour.b;
    }
  }
  geometry.setAttribute('color',new THREE.BufferAttribute(rgb,3));
  // Newly created geometry uploads all modified positions on first render.
  geometry.computeVertexNormals();
  return geometry;
}
