import {useMemo} from 'react';
import {conductorSpans} from './wire-appearance';
import {SharedWireTwists} from './SharedWireTwists';
import * as THREE from 'three';
import {electricalForProject,projectNetColor} from '../domain/electrical';
import type {ProjectDocument} from '../domain/document';
import type {PhysicalWire} from '../wiring/model/wire';
import type {Vec3} from '../domain/geometry';

/** A live, read-only preview using the same net colors and full wire diameter
 * as applied conductors. A depth-independent outline keeps underside wires
 * visible while inspecting from the component side. */
function PreviewSegment({from,to,radius,color,metal=false,bridge=false}:{
  from:Vec3;to:Vec3;radius:number;color:string;metal?:boolean;bridge?:boolean;
}){
  const transform=useMemo(()=>{
    const a=new THREE.Vector3(...from),b=new THREE.Vector3(...to);
    const delta=b.clone().sub(a);
    return {position:a.add(b).multiplyScalar(.5),
      rotation:new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0,1,0),delta.clone().normalize()),
      length:delta.length()};
  },[from,to]);
  if(transform.length<1e-5)return null;
  if(bridge)return <mesh position={transform.position} rotation={[0,-Math.atan2(to[2]-from[2],to[0]-from[0]),0]} raycast={()=>null} renderOrder={301}>
    <boxGeometry args={[transform.length,.04,radius*2]}/><meshStandardMaterial color="#CBCFD6" metalness={.78} roughness={.25} depthTest={false} depthWrite={false}/>
  </mesh>;
  return <group position={transform.position} quaternion={transform.rotation}
    renderOrder={300} raycast={()=>null}>
    <mesh raycast={()=>null} renderOrder={300}
      scale={[radius*1.11,transform.length+.016,radius*1.11]}>
      <cylinderGeometry args={[1,1,1,16]}/>
      <meshBasicMaterial color="#15202E" side={THREE.BackSide}
        depthTest={false} depthWrite={false}/>
    </mesh>
    <mesh raycast={()=>null} renderOrder={301}
      scale={[radius,transform.length,radius]}>
      <cylinderGeometry args={[1,1,1,16]}/>
      <meshStandardMaterial color={color} roughness={metal?.25:.73} metalness={metal?.78:.06}
        depthTest={false} depthWrite={false}/>
    </mesh>
  </group>;
}
export function AutoRoutePreview({project,wires}:{
  project:ProjectDocument;wires:readonly PhysicalWire[];
}){
  const withPreview=useMemo(()=>({...project,wires:[...project.wires,...wires]}),
    [project,wires]);
  const nets=useMemo(()=>electricalForProject(withPreview).wireNets,[withPreview]);
  return <group name="autorouting-preview" raycast={()=>null}>
    {wires.map(wire=>{
      const color=nets[wire.id]?projectNetColor(project,nets[wire.id]):'#FE7439';
      return <group key={wire.id} raycast={()=>null}>
        {conductorSpans(wire).map(span=><PreviewSegment key={span.segmentIndex+':'+span.spanIndex}
          from={span.start} to={span.end} radius={wire.diameterMm/2*(span.exposed&&!wire.solderBridgeStart?0.64:1)}
          metal={span.exposed} bridge={Boolean(wire.solderBridgeStart&&span.segmentIndex===wire.points.length-2)}
          color={span.exposed?'#D79A60':color}/>)}
      </group>;
    })}
    <SharedWireTwists wires={withPreview.wires} preview/>
  </group>;
}

