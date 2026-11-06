import { useCallback, useEffect, useRef } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { GizmoHelper, GizmoViewport, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Board } from './Board';
import { Wires } from './Wires';
import { PlacedComponents } from './PlacedComponents';
import { useEditor } from '../app/store';
import { boardFaceFromCameraY, snapComponent, type BoardProjection } from '../domain/placement-validation';

export type ViewPreset = 'isometric' | 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';

export interface CameraCommand {
  preset: ViewPreset;
  revision: number;
  /** When provided, focus this world-space point without changing orbit orientation. */
  focus?: [number, number, number];
}

export type BoardProjector = (clientX:number,clientY:number)=>BoardProjection|null;

interface Workspace3DProps {
  showGrid: boolean;
  showBoard: boolean;
  cameraCommand: CameraCommand;
  onComponentMenu?: (id: string, x: number, y: number) => void;
  onProjector?: (fn:BoardProjector|null)=>void;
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

/** Exposes R3F's live camera ray for browser drag across DOM regions.
 * The board is always the fixed X/Z plane; front/back determines mounting
 * face, so dragging is never affected by the rendered model's Y offset. */
function BoardProjectionBridge({ onProjector }: {
  onProjector?: (fn:BoardProjector|null)=>void;
}) {
  const { camera, gl } = useThree();
  const board = useEditor(state=>state.document.board);
  const project = useCallback<BoardProjector>((clientX,clientY) => {
    const rect = gl.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height
      || clientX<rect.left || clientX>rect.right
      || clientY<rect.top || clientY>rect.bottom) return null;
    const pointer = new THREE.Vector2(
      (clientX-rect.left)/rect.width*2-1,
      1-(clientY-rect.top)/rect.height*2,
    );
    const side = boardFaceFromCameraY(board,camera.position.y);
    const y = side==='bottom' ? -board.thicknessMm : 0;
    const caster = new THREE.Raycaster();
    caster.setFromCamera(pointer,camera);
    const intersection = caster.ray.intersectPlane(
      new THREE.Plane(new THREE.Vector3(0,1,0),-y),
      new THREE.Vector3(),
    );
    if (!intersection) return null;
    const halfW=(board.columns+1)*board.pitchMm/2;
    const halfD=(board.rows+1)*board.pitchMm/2;
    if (Math.abs(intersection.x)>halfW || Math.abs(intersection.z)>halfD)
      return null;
    return {x:intersection.x,z:intersection.z,side};
  },[camera,gl,board]);
  useEffect(()=>{
    onProjector?.(project);
    return ()=>onProjector?.(null);
  },[onProjector,project]);
  return null;
}

function Scene({ showGrid, showBoard, cameraCommand, onComponentMenu, onProjector }: Workspace3DProps) {
  const manipulating = useEditor(state => Boolean(state.placementGesture));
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
        enabled={!manipulating}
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
      <BoardProjectionBridge onProjector={onProjector}/>
      <GizmoHelper alignment="bottom-right" margin={[68, 68]}>
        <GizmoViewport axisColors={['#d66b62', '#5ca46f', '#5b8ce1']} labelColor="#ffffff" />
      </GizmoHelper>
    </>
  );
}

export function Workspace3D({ showGrid, showBoard, cameraCommand, onComponentMenu, onProjector }: Workspace3DProps) {
  const selectedComponentId = useEditor(state=>state.selectedComponentId);
  const tool = useEditor(state=>state.tool);
  const gesture = useEditor(state=>state.placementGesture);
  const board = useEditor(state=>state.document.board);
  const updateCommandPreview = (clientX:number,clientY:number) => {
    if (tool!=='place' || !selectedComponentId || gesture?.source==='browser') return;
    const state = useEditor.getState();
    if (!state.placementGesture) state.beginPlacementGesture(selectedComponentId,'command');
    const projection = localProjector.current?.(clientX,clientY);
    const current = useEditor.getState().placementGesture?.candidate;
    const candidate = projection ? snapComponent(board,selectedComponentId,
      projection.x,projection.z,projection.side,current?.rotationQuarterTurns??0):null;
    state.updatePlacementGesture(candidate);
  };
  const localProjector = useRef<BoardProjector|null>(null);
  const handleProjector = useCallback((fn:BoardProjector|null) => {
    localProjector.current=fn;
    onProjector?.(fn);
  },[onProjector]);
  return (
    <div className="cad-canvas"
      onPointerMove={event=>updateCommandPreview(event.clientX,event.clientY)}
      onPointerLeave={()=>{
        const state=useEditor.getState();
        if (state.placementGesture?.source==='command')
          state.updatePlacementGesture(null);
      }}>
      <Canvas
        camera={{ position: [62, 75, 74], fov: 45, near: 0.1, far: 1000 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        dpr={[1, 2]}
        onCreated={({ gl }) => { gl.outputColorSpace = THREE.SRGBColorSpace; }}
      >
        <Scene showGrid={showGrid} showBoard={showBoard}
          cameraCommand={cameraCommand} onComponentMenu={onComponentMenu}
          onProjector={handleProjector} />
      </Canvas>
    </div>
  );
}
