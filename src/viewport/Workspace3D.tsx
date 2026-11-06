import { useEffect } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { GizmoHelper, GizmoViewport, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Board } from './Board';
import { Wires } from './Wires';
import { PlacedComponents } from './PlacedComponents';

export type ViewPreset = 'isometric' | 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';

export interface CameraCommand {
  preset: ViewPreset;
  revision: number;
  /** When provided, focus this world-space point without changing orbit orientation. */
  focus?: [number, number, number];
}

interface Workspace3DProps {
  showGrid: boolean;
  showBoard: boolean;
  cameraCommand: CameraCommand;
  onComponentMenu?: (id: string, x: number, y: number) => void;
}

const CAMERA_DISTANCE = 105;

const CAMERA_POSITIONS: Record<ViewPreset, readonly [number, number, number]> = {
  isometric: [62, 75, 74],
  top: [0.01, CAMERA_DISTANCE, 0],
  bottom: [0.01, -CAMERA_DISTANCE, 0],
  front: [0, 12, CAMERA_DISTANCE],
  back: [0, 12, -CAMERA_DISTANCE],
  left: [-CAMERA_DISTANCE, 12, 0],
  right: [CAMERA_DISTANCE, 12, 0],
};

function CameraController({ command }: { command: CameraCommand }) {
  const { camera, controls, invalidate } = useThree();

  useEffect(() => {
    const orbit = controls as unknown as { target: THREE.Vector3; update: () => void } | null;
    const target = command.focus ? new THREE.Vector3(...command.focus) : new THREE.Vector3();
    if (command.focus) {
      const offset = camera.position.clone()
        .sub(orbit?.target ?? new THREE.Vector3());
      if (offset.lengthSq() < 1) offset.set(...CAMERA_POSITIONS[command.preset]);
      offset.setLength(Math.min(offset.length(), 48));
      camera.position.copy(target).add(offset);
    } else {
      const [x, y, z] = CAMERA_POSITIONS[command.preset];
      camera.position.set(x, y, z);
    }
    camera.up.set(0, 1, 0);
    if (orbit) {
      orbit.target.copy(target);
      orbit.update();
    } else {
      camera.lookAt(target);
    }
    invalidate();
  }, [command, camera, controls, invalidate]);

  return null;
}

function Scene({ showGrid, showBoard, cameraCommand, onComponentMenu }: Workspace3DProps) {
  return (
    <>
      <color attach="background" args={['#f1f3f6']} />
      <ambientLight intensity={1.8} />
      <hemisphereLight args={['#ffffff', '#a3a9b2', 1.0]} />
      <directionalLight position={[30, 55, 35]} intensity={2.5} />
      <directionalLight position={[-25, 18, -15]} intensity={0.8} />
      {showGrid && <gridHelper args={[250, 100, '#d5d9e1', '#e0e4ea']} position={[0, -2.6, 0]} />}
      {showBoard && <Board />}
      <Wires />
      <PlacedComponents onComponentMenu={onComponentMenu} />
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
        maxDistance={260}
        enableDamping
        dampingFactor={0.14}
      />
      <CameraController command={cameraCommand} />
      <GizmoHelper alignment="bottom-right" margin={[68, 68]}>
        <GizmoViewport axisColors={['#d66b62', '#5ca46f', '#5b8ce1']} labelColor="#ffffff" />
      </GizmoHelper>
    </>
  );
}

export function Workspace3D({ showGrid, showBoard, cameraCommand, onComponentMenu }: Workspace3DProps) {
  return (
    <div className="cad-canvas">
      <Canvas
        camera={{ position: [62, 75, 74], fov: 45, near: 0.1, far: 1000 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        dpr={[1, 2]}
        onCreated={({ gl }) => { gl.outputColorSpace = THREE.SRGBColorSpace; }}
      >
        <Scene showGrid={showGrid} showBoard={showBoard}
          cameraCommand={cameraCommand} onComponentMenu={onComponentMenu} />
      </Canvas>
    </div>
  );
}
