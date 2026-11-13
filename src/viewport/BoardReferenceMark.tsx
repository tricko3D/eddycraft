import {useRef} from 'react';
import {useFrame} from '@react-three/fiber';
import type {Group, Mesh} from 'three';
import type {BoardInstance} from '../domain/document';
import {boardReferenceMark, referenceMarkFrame, REFERENCE_MARK_DURATION} from '../domain/build-guide/reference-mark';

export function BoardReferenceMark({board, animate}: {board: BoardInstance; animate: boolean}) {
  const {position, radius} = boardReferenceMark(board);
  const marker = useRef<Group>(null);
  const dot = useRef<Mesh>(null);
  const elapsed = useRef(0);
  useFrame((_, delta) => {
    if (!animate || !marker.current || !dot.current) return;
    elapsed.current = Math.min(REFERENCE_MARK_DURATION, elapsed.current + delta);
    const frame = referenceMarkFrame(elapsed.current);
    marker.current.visible = frame.markerVisible;
    marker.current.position.set(...frame.markerPosition);
    dot.current.scale.setScalar(frame.dotScale);
  });
  return <group position={[...position]}>
    <mesh ref={dot} rotation={[-Math.PI / 2, 0, 0]} raycast={()=>null}
      scale={animate ? 0.001 : 1}>
      <circleGeometry args={[radius, 24]}/>
      <meshBasicMaterial color="#19191b"/>
    </mesh>
    {animate && <group ref={marker} position={[0, 9, 0]} rotation={[0, 0, -0.18]}>
      <BuildGuideSharpie/>
    </group>}
  </group>;
}

export function BuildGuideSharpie() {
  return <group>
      <mesh position={[0, 8, 0]} raycast={()=>null}>
        <cylinderGeometry args={[1.5, 1.35, 12, 16]}/>
        <meshStandardMaterial color="#b7b9bd"/>
      </mesh>
      <mesh position={[0, 1.05, 0]} raycast={()=>null}>
        <cylinderGeometry args={[1.28, 0.38, 2.1, 16]}/>
        <meshStandardMaterial color="#222226"/>
      </mesh>
  </group>;
}
