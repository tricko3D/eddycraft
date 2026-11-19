import * as THREE from 'three';
import type {BoardHole,BoardInstance} from '../domain/document';
import {boardHoleWorld} from '../domain/geometry/board-frames';

/** Always-visible build-guide solder target, even before or after playback.
 * It is inside the flip group so it follows the actual solder pad. */
export function BuildGuideSolderTarget({board,hole}:{
  board:BoardInstance;hole:BoardHole;
}) {
  const [x,,z]=boardHoleWorld(board,hole);
  const y=-board.definition.thicknessMm-0.16;
  return <group position={[x,y,z]} raycast={()=>null}>
    <mesh rotation={[-Math.PI/2,0,0]} renderOrder={40} raycast={()=>null}>
      <ringGeometry args={[0.88,1.35,48]}/>
      <meshBasicMaterial color="#FFCB46" side={THREE.DoubleSide}
        depthTest={false} depthWrite={false} toneMapped={false}/>
    </mesh>
    <mesh rotation={[-Math.PI/2,0,0]} renderOrder={40} raycast={()=>null}>
      <ringGeometry args={[1.59,1.73,48]}/>
      <meshBasicMaterial color="#1C2933" side={THREE.DoubleSide}
        depthTest={false} depthWrite={false} toneMapped={false}/>
    </mesh>
  </group>;
}
