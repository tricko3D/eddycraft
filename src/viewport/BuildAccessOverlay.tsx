import {useMemo} from 'react';
import {Line} from '@react-three/drei';
import type {ProjectDocument} from '../domain/document';
import type {BuildAccessFinding} from '../domain/build-guide/access';
import type {AssemblyVisibility} from '../app/assembly-view-settings';
import {componentObstacles} from '../wiring/editor/component-obstacles';
import {useModelAssets} from './model-assets';

export function BuildAccessOverlay({project, finding, visibility}: {
  project: ProjectDocument; finding: BuildAccessFinding; visibility: AssemblyVisibility;
}) {
  const records = useModelAssets(state => state.records);
  const outlines = useMemo(() => componentObstacles(project, records)
    .filter(obstacle => finding.componentIds.includes(obstacle.componentId)),
  [project, records, finding]);

  return <group>
    {visibility.wires && project.wires.filter(wire => finding.wireIds.includes(wire.id)).map(wire =>
      <Line key={wire.id} points={wire.points.map(point => [...point] as [number, number, number])}
        color="#F5BB55" lineWidth={2} depthTest={false} depthWrite={false} raycast={()=>null}/>)}
    {visibility.components && outlines.map(({min, max}, index) =>
      <mesh key={index} position={[(min[0]+max[0])/2, (min[1]+max[1])/2, (min[2]+max[2])/2]}
        raycast={()=>null}>
        <boxGeometry args={[max[0]-min[0], max[1]-min[1], max[2]-min[2]]}/>
        <meshBasicMaterial color="#F5BB55" wireframe depthTest={false} depthWrite={false}/>
      </mesh>)}
    {visibility.board && <mesh position={[...finding.focus]} raycast={()=>null} rotation={[Math.PI/2, 0, 0]}>
      <ringGeometry args={[0.7, 0.95, 24]}/>
      <meshBasicMaterial color="#F5BB55" side={2} depthTest={false} depthWrite={false}/>
    </mesh>}
  </group>;
}
