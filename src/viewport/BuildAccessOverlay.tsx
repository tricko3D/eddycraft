import {Line} from '@react-three/drei';
import type {ProjectDocument} from '../domain/document';
import type {BuildAccessFinding} from '../domain/build-guide/access';
import type {AssemblyVisibility} from '../app/assembly-view-settings';

export function BuildAccessOverlay({project, finding, visibility}: {
  project: ProjectDocument; finding: BuildAccessFinding; visibility: AssemblyVisibility;
}) {
  return <group>
    {visibility.wires && project.wires.filter(wire => finding.wireIds.includes(wire.id)).map(wire =>
      <Line key={wire.id} points={wire.points.map(point => [...point] as [number, number, number])}
        color="#F5BB55" lineWidth={2} depthTest={false} depthWrite={false} raycast={()=>null}/>)}
    {visibility.components && finding.componentBounds?.map(({componentId,min,max})=>
      <mesh key={componentId} position={[(min[0]+max[0])/2,(min[1]+max[1])/2,(min[2]+max[2])/2]}
        raycast={()=>null}>
        <boxGeometry args={[max[0]-min[0],max[1]-min[1],max[2]-min[2]]}/>
        <meshBasicMaterial color="#F5BB55" transparent opacity={0.13} depthWrite={false}/>
      </mesh>)}
    {visibility.board && <mesh position={[...finding.focus]} raycast={()=>null} rotation={[Math.PI/2, 0, 0]}>
      <ringGeometry args={[0.7, 0.95, 24]}/>
      <meshBasicMaterial color="#F5BB55" side={2} depthTest={false} depthWrite={false}/>
    </mesh>}
  </group>;
}
