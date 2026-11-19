import {Html} from '@react-three/drei';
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
    <Html position={[3.6,-0.55,1.8]} center style={{pointerEvents:'none'}}>
      <div style={{whiteSpace:'nowrap',padding:'4px 7px',borderRadius:4,
        border:'1px solid #FFCB46',background:'#1C2933',color:'#FFE6A5',
        fontSize:11,fontWeight:700,letterSpacing:'0.3px',
        boxShadow:'0 2px 8px rgba(0,0,0,0.45)'}}>SOLDER HERE</div>
    </Html>
  </group>;
}
