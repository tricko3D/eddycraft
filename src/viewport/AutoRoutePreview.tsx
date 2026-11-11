import {useLayoutEffect,useMemo,useRef} from 'react';
import {conductorSpans} from './wire-appearance';
import {SharedWireTwists} from './SharedWireTwists';
import * as THREE from 'three';
import {electricalForProject,projectNetColor} from '../domain/electrical';
import type {ProjectDocument} from '../domain/document';
import type {PhysicalWire} from '../wiring/model/wire';
import type {Vec3} from '../domain/geometry';

interface Span {
  from:Vec3;to:Vec3;radius:number;color:string;
}
/** One instanced shell and core per material group. A large routing plan
 * therefore uses a handful of draw calls rather than two meshes per segment.
 * Every instance retains the exact native wire endpoints and diameter. */
function SegmentInstances({spans,metal}:{spans:readonly Span[];metal:boolean}){
  const shell=useRef<THREE.InstancedMesh>(null);
  const core=useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(()=>{
    const center=new THREE.Vector3(),from=new THREE.Vector3(),to=new THREE.Vector3();
    const dummy=new THREE.Object3D(),up=new THREE.Vector3(0,1,0);
    const color=new THREE.Color();
    spans.forEach((span,index)=>{
      from.set(...span.from);to.set(...span.to);
      center.addVectors(from,to).multiplyScalar(.5);
      const delta=to.sub(from),length=delta.length();
      dummy.position.copy(center);
      dummy.quaternion.setFromUnitVectors(up,delta.normalize());
      dummy.scale.set(span.radius,length,span.radius);
      dummy.updateMatrix();
      core.current?.setMatrixAt(index,dummy.matrix);
      dummy.scale.set(span.radius*1.11,length+.016,span.radius*1.11);
      dummy.updateMatrix();
      shell.current?.setMatrixAt(index,dummy.matrix);
      core.current?.setColorAt(index,color.set(span.color));
    });
    if(core.current){
      core.current.instanceMatrix.needsUpdate=true;
      if(core.current.instanceColor)core.current.instanceColor.needsUpdate=true;
    }
    if(shell.current)shell.current.instanceMatrix.needsUpdate=true;
  },[spans]);
  if(!spans.length)return null;
  return <group raycast={()=>null}>
    <instancedMesh ref={shell} args={[undefined,undefined,spans.length]}
      renderOrder={0} raycast={()=>null}>
      <cylinderGeometry args={[1,1,1,12]}/>
      <meshBasicMaterial color="#15202E" side={THREE.BackSide} depthTest depthWrite/>
    </instancedMesh>
    <instancedMesh ref={core} args={[undefined,undefined,spans.length]}
      renderOrder={0} raycast={()=>null}>
      <cylinderGeometry args={[1,1,1,12]}/>
      <meshStandardMaterial color="#ffffff" roughness={metal?.25:.73}
        metalness={metal?.78:.06} depthTest depthWrite/>
    </instancedMesh>
  </group>;
}
function BridgeInstances({spans}:{spans:readonly Span[]}){
  const mesh=useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(()=>{
    const dummy=new THREE.Object3D();
    spans.forEach((span,index)=>{
      const [ax,ay,az]=span.from,[bx,by,bz]=span.to;
      dummy.position.set((ax+bx)/2,(ay+by)/2,(az+bz)/2);
      dummy.rotation.set(0,-Math.atan2(bz-az,bx-ax),0);
      dummy.scale.set(Math.hypot(bx-ax,bz-az),1,span.radius*2);
      dummy.updateMatrix();
      mesh.current?.setMatrixAt(index,dummy.matrix);
    });
    if(mesh.current)mesh.current.instanceMatrix.needsUpdate=true;
  },[spans]);
  if(!spans.length)return null;
  return <instancedMesh ref={mesh} args={[undefined,undefined,spans.length]}
    raycast={()=>null} renderOrder={0}>
    <boxGeometry args={[1,.04,1]}/>
    <meshStandardMaterial color="#CBCFD6" metalness={.78} roughness={.25}
      depthTest depthWrite/>
  </instancedMesh>;
}
export function AutoRoutePreview({project,wires}:{
  project:ProjectDocument;wires:readonly PhysicalWire[];
}){
  const withPreview=useMemo(()=>({...project,wires:[...project.wires,...wires]}),
    [project,wires]);
  const nets=useMemo(()=>electricalForProject(withPreview).wireNets,[withPreview]);
  const groups=useMemo(()=>{
    const insulated:Span[]=[],bare:Span[]=[],bridges:Span[]=[];
    for(const wire of wires){
      const net=nets[wire.id];
      const color=net?projectNetColor(project,net):'#FE7439';
      for(const span of conductorSpans(wire)){
        const item={from:span.start,to:span.end,
          radius:wire.diameterMm/2*(span.exposed && !wire.solderBridgeStart ? 0.64 : 1),
          color:span.exposed?'#D79A60':color};
        if(Math.hypot(item.from[0]-item.to[0],
          item.from[1]-item.to[1],item.from[2]-item.to[2])<1e-5)continue;
        if(wire.solderBridgeStart&&span.segmentIndex===wire.points.length-2)
          bridges.push(item);
        else if(span.exposed)bare.push(item);
        else insulated.push(item);
      }
    }
    return {insulated,bare,bridges};
  },[project,wires,nets]);
  return <group name="autorouting-preview" raycast={()=>null}>
    <SegmentInstances spans={groups.insulated} metal={false}/>
    <SegmentInstances spans={groups.bare} metal/>
    <BridgeInstances spans={groups.bridges}/>
    <SharedWireTwists wires={withPreview.wires}/>
  </group>;
}
