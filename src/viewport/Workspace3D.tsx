import { Canvas } from '@react-three/fiber';
import { GizmoHelper, GizmoViewport, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Board } from './Board';
import { Wires } from './Wires';

function Scene() {
  return (
    <>
      <color attach="background" args={['#111b27']} />
      <ambientLight intensity={1.15} />
      <directionalLight position={[30, 55, 35]} intensity={2.3} />
      <directionalLight position={[-25, 18, -15]} intensity={0.7} />
      <gridHelper args={[180, 90, '#344555', '#273747']} position={[0, -2.6, 0]} />
      <Board />
      <Wires />
      <OrbitControls
        makeDefault
        target={[0, 0, 0]}
        mouseButtons={{
          LEFT: -1 as THREE.MOUSE,
          MIDDLE: THREE.MOUSE.ROTATE,
          RIGHT: THREE.MOUSE.PAN,
        }}
        zoomSpeed={-1}
        minDistance={12}
        maxDistance={250}
        enableDamping
        dampingFactor={0.14}
      />
      <GizmoHelper alignment="bottom-right" margin={[76, 74]}>
        <GizmoViewport
          axisColors={['#df8c84', '#91ce9c', '#8cb8ec']}
          labelColor="#111923"
        />
      </GizmoHelper>
    </>
  );
}

export function Workspace3D() {
  return (
    <Canvas
      camera={{ position: [56, 71, 83], fov: 45, near: 0.1, far: 1000 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      dpr={[1, 2]}
      onCreated={({ gl }) => {
        gl.outputColorSpace = THREE.SRGBColorSpace;
      }}
    >
      <Scene />
    </Canvas>
  );
}
