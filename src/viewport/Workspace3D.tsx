import { useCallback, useEffect } from 'react';
import { Canvas, events as fiberEvents, useThree } from '@react-three/fiber';
import { GizmoHelper, GizmoViewport, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { BoardsScene } from './BoardsScene';
import { Wires } from './Wires';
import { prioritizeEditorIntersections } from './gizmos/viewport-picking';
import { PlacedComponents } from './PlacedComponents';
import {ViewportErrorBoundary} from './ViewportErrorBoundary';
import { useEditor } from '../app/store';
import { boardFaceFromCameraY, type BoardProjection } from '../domain/placement-validation';
import {assemblyBoards} from '../domain/document';
import {boardPhysicalSize,rotateBoardVector} from '../domain/board-assembly';
import type { NavigationInput } from '../app/navigation-input';
import type { AssemblyDisplayStyle, AssemblyVisibility } from '../app/assembly-view-settings';

export type ViewPreset = 'isometric' | 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';

export interface CameraCommand {
  preset: ViewPreset;
  revision: number;
  /** When provided, focus this world-space point without changing orbit orientation. */
  focus?: [number, number, number];
}

export type BoardProjector = (clientX:number,clientY:number)=>BoardProjection|null;

interface Workspace3DProps {
  visibility: AssemblyVisibility;
  displayStyle: AssemblyDisplayStyle;
  cameraCommand: CameraCommand;
  navigationInput: NavigationInput;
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
  const doc = useEditor(state=>state.document);
  const preferredId=useEditor(state=>state.selectedBoardId);
  const project = useCallback<BoardProjector>((clientX,clientY) => {
    const rect = gl.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height
      || clientX<rect.left || clientX>rect.right
      || clientY<rect.top || clientY>rect.bottom) return null;
    const pointer = new THREE.Vector2(
      (clientX-rect.left)/rect.width*2-1,
      1-(clientY-rect.top)/rect.height*2,
    );
    const instances=assemblyBoards(doc);
    const selected=instances.find(b=>b.id===preferredId)??instances[0];
    const side=boardFaceFromCameraY(selected.definition,camera.position.y);
    const y=side==='bottom'?-selected.definition.thicknessMm:0;
    const caster = new THREE.Raycaster();
    caster.setFromCamera(pointer,camera);
    const intersection = caster.ray.intersectPlane(
      new THREE.Plane(new THREE.Vector3(0,1,0),-y),
      new THREE.Vector3(),
    );
    if (!intersection) return null;
    // The placement plane continues beyond the substrate. This permits
    // staged parts to remain exactly where dropped instead of being magnetized
    // back to the nearest board hole.
    // Every board has its own hole-grid origin and quarter-turn orientation.
    // Prefer the selected board when staging a part outside the substrate.
    const containing=instances.find(b=>{
      const [x,z]=rotateBoardVector(intersection.x-b.positionMm[0],
        intersection.z-b.positionMm[1],-b.rotationQuarterTurns);
      const [w,d]=boardPhysicalSize(b.definition);
      return Math.abs(x)<=w/2&&Math.abs(z)<=d/2;
    });
    const board=containing??selected;
    const [x,z]=rotateBoardVector(intersection.x-board.positionMm[0],
      intersection.z-board.positionMm[1],-board.rotationQuarterTurns);
    return {x,z,side,boardId:board.id};
  },[camera,gl,doc,preferredId]);
  useEffect(()=>{
    onProjector?.(project);
    return ()=>onProjector?.(null);
  },[onProjector,project]);
  return null;
}

function Scene({ visibility, displayStyle, cameraCommand, navigationInput, onComponentMenu, onProjector }: Workspace3DProps) {
  const manipulating = useEditor(state => Boolean(state.placementGesture));
  const wireHandleDragging=useEditor(state=>state.wireHandleDragging);
  return (
    <>
      <color attach="background" args={['#f1f3f6']} />
      <ambientLight intensity={1.8} />
      <hemisphereLight args={['#ffffff', '#a3a9b2', 1.0]} />
      <directionalLight position={[30, 55, 35]} intensity={2.5} />
      <directionalLight position={[-25, 18, -15]} intensity={0.8} />
      {visibility.grid && <gridHelper args={[250, 100, '#d5d9e1', '#e0e4ea']} position={[0, -2.6, 0]} />}
      {visibility.board && <BoardsScene displayStyle={displayStyle}/>}
      {visibility.wires && <Wires displayStyle={displayStyle}/>}
      {(visibility.components || visibility.footprintComponentSide ||
        visibility.footprintSolderSide) && <PlacedComponents
          displayStyle={displayStyle} showComponents={visibility.components}
          showFootprintComponentSide={visibility.footprintComponentSide}
          showFootprintSolderSide={visibility.footprintSolderSide}
          onComponentMenu={onComponentMenu}/>}
      <OrbitControls
        enabled={!manipulating && !wireHandleDragging}
        makeDefault
        target={[0, 0, 0]}
        mouseButtons={navigationInput === 'mouse'
          ? {
              // Original desktop mouse mapping.
              LEFT: -1 as THREE.MOUSE,
              MIDDLE: THREE.MOUSE.ROTATE,
              RIGHT: THREE.MOUSE.PAN,
            }
          : {
              // Works on MacBook and Windows precision trackpads.
              LEFT: THREE.MOUSE.ROTATE,
              MIDDLE: THREE.MOUSE.DOLLY,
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

export function Workspace3D({ visibility, displayStyle, cameraCommand, navigationInput, onComponentMenu, onProjector }: Workspace3DProps) {
  const handleProjector = useCallback((fn:BoardProjector|null) => {
    onProjector?.(fn);
  },[onProjector]);
  return (
    <div className="cad-canvas">
      <ViewportErrorBoundary>
      <Canvas
        events={state=>({...fiberEvents(state),
          filter:hits=>prioritizeEditorIntersections(hits),
        })}
        camera={{ position: [62, 75, 74], fov: 45, near: 0.1, far: 1000 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        dpr={[1, 2]}
        onPointerMissed={() => useEditor.getState().clearSelection()}
        onCreated={({ gl }) => { gl.outputColorSpace = THREE.SRGBColorSpace; }}
      >
        <Scene visibility={visibility} displayStyle={displayStyle}
          cameraCommand={cameraCommand} navigationInput={navigationInput} onComponentMenu={onComponentMenu}
          onProjector={handleProjector} />
      </Canvas>
      </ViewportErrorBoundary>
    </div>
  );
}
