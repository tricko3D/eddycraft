import {useMemo} from 'react';
import * as THREE from 'three';
import type {PhysicalWire} from '../wiring/model/wire';
import type {Vec3} from '../domain/geometry';

/** Read-only ghost geometry. Never participates in picking or serialized wires.
 * Camera navigation, existing Wires and their gizmos stay mounted. */
function GhostSegment({from,to,radius}:{from:Vec3;to:Vec3;radius:number}){
  const transform=useMemo(()=>{
    const a=new THREE.Vector3(...from),b=new THREE.Vector3(...to);
    const delta=b.clone().sub(a);
    return {position:a.add(b).multiplyScalar(.5),
      rotation:new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0,1,0),delta.clone().normalize()),
      length:delta.length()};
  },[from,to]);
  if(transform.length<1e-5)return null;
  return <mesh position={transform.position} quaternion={transform.rotation}
    raycast={()=>null} renderOrder={20}>
    <cylinderGeometry args={[radius,radius,transform.length,10]}/>
    <meshStandardMaterial color="#27aab4" emissive="#0a3847"
      transparent opacity={.78} depthWrite={false}/>
  </mesh>;
}
export function AutoRoutePreview({wires}:{wires:readonly PhysicalWire[]}){
  return <group name="autorouting-preview" raycast={()=>null}>
    {wires.map(wire=><group key={wire.id}>
      {wire.points.slice(1).map((to,i)=><GhostSegment key={i}
        from={wire.points[i]} to={to} radius={wire.diameterMm*.58}/>)}
    </group>)}
  </group>;
}
