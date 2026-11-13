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
    {visibility.board && <mesh position={[...finding.focus]} raycast={()=>null} rotation={[Math.PI/2, 0, 0]}>
      <ringGeometry args={[0.7, 0.95, 24]}/>
      <meshBasicMaterial color="#F5BB55" side={2} depthTest={false} depthWrite={false}/>
    </mesh>}
  </group>;
}
