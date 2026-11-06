import { useEffect, useMemo, useRef, useState } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useEditor } from '../app/store';
import { type BoardDefinition, type ComponentPlacement, type PhysicalFootprint } from '../domain/document';
import { componentFrame } from '../domain/physical-placement';
import { snapComponent } from '../domain/placement-validation';
import { type GizmoLayout } from './component-gizmo-layout';
import { normalizedQuarterTurn, projectedAxisOffsetMm } from '../domain/gizmo-movement';

type Handle = 'x+' | 'x-' | 'z+' | 'z-' | 'rotate' | 'flip';
type Drag = {
  pointerId: number;
  detach: () => void;
};
const X_COLOR = '#e06e61';
const Z_COLOR = '#548ce2';
const ROTATE_COLOR = '#d6a041';
const FLIP_COLOR = '#43a597';
const UP = new THREE.Vector3(0, 1, 0);

const ARROWS: { id: Handle; axis: 'x' | 'z'; direction: [number, number, number]; color: string }[] = [
  { id: 'x+', axis: 'x', direction: [1, 0, 0], color: X_COLOR },
  { id: 'x-', axis: 'x', direction: [-1, 0, 0], color: X_COLOR },
  { id: 'z+', axis: 'z', direction: [0, 0, 1], color: Z_COLOR },
  { id: 'z-', axis: 'z', direction: [0, 0, -1], color: Z_COLOR },
];

function boardPoint(
  native: PointerEvent, gl: THREE.WebGLRenderer, camera: THREE.Camera, y: number,
): THREE.Vector3 | null {
  const rect = gl.domElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const pointer = new THREE.Vector2(
    ((native.clientX - rect.left) / rect.width) * 2 - 1,
    1 - ((native.clientY - rect.top) / rect.height) * 2,
  );
  const ray = new THREE.Raycaster();
  ray.setFromCamera(pointer, camera);
  return ray.ray.intersectPlane(
    new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), new THREE.Vector3(),
  );
}

function rotationAngle(point: THREE.Vector3, x: number, z: number): number {
  return Math.atan2(point.z - z, point.x - x);
}

function ArrowHandle({ axis, color, direction, distance, active, onHover, onPointerDown }: {
  axis: 'x' | 'z';
  color: string;
  direction: [number, number, number];
  distance: number;
  active: boolean;
  onHover: (hovered: boolean) => void;
  onPointerDown: (event: ThreeEvent<PointerEvent>) => void;
}) {
  const unit = useMemo(() => new THREE.Vector3(...direction), [direction]);
  const rotation = useMemo(
    () => new THREE.Quaternion().setFromUnitVectors(UP, unit), [unit],
  );
  const shaftLength = 3.2;
  const shaftCenter = unit.clone().multiplyScalar(distance + shaftLength / 2);
  const tip = unit.clone().multiplyScalar(distance + shaftLength + 0.6);
  const events = {
    onPointerDown,
    onPointerOver: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      onHover(true);
      document.body.style.cursor = 'grab';
    },
    onPointerOut: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      onHover(false);
      document.body.style.cursor = '';
    },
    onClick: (event: ThreeEvent<MouseEvent>) => event.stopPropagation(),
  };
  return <group {...events} userData={{ action: `Move along ${axis.toUpperCase()}` }}>
    <mesh position={shaftCenter} quaternion={rotation} renderOrder={22}>
      <cylinderGeometry args={[active ? 0.23 : 0.17, active ? 0.23 : 0.17, shaftLength, 14]}/>
      <meshBasicMaterial color={color} depthTest={false} depthWrite={false} toneMapped={false}/>
    </mesh>
    <mesh position={tip} quaternion={rotation} renderOrder={23}>
      <coneGeometry args={[active ? 0.64 : 0.52, 1.15, 18]}/>
      <meshBasicMaterial color={color} depthTest={false} depthWrite={false} toneMapped={false}/>
    </mesh>
    {/* The enlarged invisible hit area makes the arrow practical to grab while zoomed out. */}
    <mesh position={shaftCenter} quaternion={rotation}>
      <cylinderGeometry args={[0.85, 0.85, shaftLength + 1, 12]}/>
      <meshBasicMaterial transparent opacity={0} depthWrite={false} depthTest={false}/>
    </mesh>
  </group>;
}

/** Genuine 3D manipulation handles, matching the wire endpoint gizmo. Four
 * coloured board-plane arrows move along X/Z, a 3D ring rotates about Y,
 * and a distinct two-face puck flips mounting side. No floating HTML toolbar
 * and no free vertical movement or pitch/roll. */
export function PlacementGizmos({ componentId, placement, board, footprint, layout }: {
  componentId: string;
  placement: ComponentPlacement;
  board: BoardDefinition;
  footprint?: PhysicalFootprint;
  layout: GizmoLayout;
}) {
  const { gl, camera } = useThree();
  const dragRef = useRef<Drag | null>(null);
  const [hovered, setHovered] = useState<Handle | null>(null);
  const frame=componentFrame(board,placement,footprint);
  const [x,y,z]=layout.center;
  const faceY=placement.side==='top'?0:-board.thicknessMm;
  const radius=layout.radius;

  useEffect(() => () => {
    dragRef.current?.detach();
    dragRef.current = null;
    document.body.style.cursor = '';
  }, []);

  const begin = (mode: 'x' | 'z' | 'rotate', event: ThreeEvent<PointerEvent>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.nativeEvent.preventDefault();
    dragRef.current?.detach();
    if (!useEditor.getState().beginPlacementGesture(componentId,
      mode === 'rotate' ? 'rotate' : 'move')) return;

    const initialX = event.clientX;
    const initialY = event.clientY;
    const initialAnglePoint = boardPoint(event.nativeEvent, gl, camera, faceY);
    const initialAngle = initialAnglePoint
      ? rotationAngle(initialAnglePoint, x, z) : 0;
    const initialTurn = placement.rotationQuarterTurns;

    // Same screen-space axis projection used by the 3D wire gizmos. Moving a
    // handle in either signed direction changes only its chosen board axis.
    camera.updateMatrixWorld();
    const screen = gl.domElement.getBoundingClientRect();
    const project = (wx: number, wz: number) => {
      const v = new THREE.Vector3(wx, faceY, wz).project(camera);
      return [(v.x + 1) * screen.width / 2, (1 - v.y) * screen.height / 2] as const;
    };
    const from = project(x, z);
    const to = mode === 'x'
      ? project(x + board.pitchMm, z)
      : project(x, z + board.pitchMm);
    const screenStep = [to[0] - from[0], to[1] - from[1]] as const;

    const onMove = (native: PointerEvent) => {
      if (dragRef.current?.pointerId !== native.pointerId) return;
      const editor = useEditor.getState();
      if (!editor.placementGesture) {
        dragRef.current?.detach();
        dragRef.current = null;
        return;
      }
      if (mode === 'rotate') {
        const point = boardPoint(native, gl, camera, faceY);
        if (!point) { editor.updatePlacementGesture(null); return; }
        const angle = rotationAngle(point, x, z) - initialAngle;
        const delta = Math.round(angle / (Math.PI / 2));
        editor.updatePlacementGesture({
          ...placement,
          rotationQuarterTurns: normalizedQuarterTurn(initialTurn + delta),
        });
      } else {
        const delta = [native.clientX - initialX, native.clientY - initialY] as const;
        const offsetMm=projectedAxisOffsetMm(delta,screenStep,board.pitchMm);
        if (offsetMm===null) return;
        const targetX=frame.position[0]+(mode==='x'?offsetMm:0);
        const targetZ=frame.position[2]+(mode==='z'?offsetMm:0);
        editor.updatePlacementGesture(snapComponent(board,componentId,targetX,targetZ,
          placement.side,placement.rotationQuarterTurns));
      }
    };
    const end = (native: PointerEvent) => {
      if (dragRef.current?.pointerId !== native.pointerId) return;
      dragRef.current.detach();
      dragRef.current = null;
      setHovered(null);
      document.body.style.cursor = '';
      if (native.type === 'pointercancel') useEditor.getState().cancelPlacementGesture();
      else useEditor.getState().commitPlacementGesture();
    };
    const detach = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
    dragRef.current = { pointerId: event.pointerId, detach };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    document.body.style.cursor = 'grabbing';
  };

  const strokeY = placement.side === 'top' ? 0.3 : -board.thicknessMm - 0.3;
  const ringActive = hovered === 'rotate';
  return <group position={[x, y, z]}>
    <Line points={[[-radius * 0.58, strokeY - y, 0], [radius * 0.58, strokeY - y, 0]]}
      color={X_COLOR} lineWidth={1.7}/>
    <Line points={[[0, strokeY - y, -radius * 0.58], [0, strokeY - y, radius * 0.58]]}
      color={Z_COLOR} lineWidth={1.7}/>
    <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={20}
      userData={{ action: 'Rotate around board Y axis' }}
      onPointerDown={event => begin('rotate', event)}
      onPointerOver={event => {
        event.stopPropagation();
        setHovered('rotate');
        document.body.style.cursor = 'grab';
      }}
      onPointerOut={event => {
        event.stopPropagation();
        setHovered(null);
        document.body.style.cursor = '';
      }}
      onClick={event => event.stopPropagation()}>
      <torusGeometry args={[radius, ringActive ? 0.38 : 0.27, 12, 96]}/>
      <meshBasicMaterial color={ringActive ? '#f2c366' : ROTATE_COLOR}
        transparent opacity={0.95} depthTest={false} depthWrite={false}
        toneMapped={false}/>
    </mesh>
    {/* A pair of arrowheads shows the circle is draggable, not just a
        selection outline. Both tangents follow the Y-normal rotation ring. */}
    {[0.36, 3.5].map(angle => {
      const px = Math.cos(angle) * radius;
      const pz = Math.sin(angle) * radius;
      const tangent = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle));
      const quaternion = new THREE.Quaternion().setFromUnitVectors(UP, tangent);
      return <mesh key={angle} position={[px, 0, pz]} quaternion={quaternion} renderOrder={21}
        onPointerDown={event => begin('rotate', event)}
        onClick={event => event.stopPropagation()}>
        <coneGeometry args={[0.55, 1.2, 14]}/>
        <meshBasicMaterial color={ROTATE_COLOR} depthTest={false} depthWrite={false}/>
      </mesh>;
    })}
    {ARROWS.map(arrow => <ArrowHandle key={arrow.id}
      axis={arrow.axis} direction={arrow.direction} color={arrow.color}
      distance={radius + 1.8} active={hovered === arrow.id}
      onHover={active => setHovered(active ? arrow.id : null)}
      onPointerDown={event => begin(arrow.axis, event)}/>)}
    {/* Flip: two distinct 3D board-face plates and a double-ended vertical
        arrow, avoiding another circular button next to the rotation ring. */}
    <group position={[radius*0.83,0,-radius*0.83]}
      userData={{action:'Flip to opposite board face'}}
      onPointerDown={event=>event.stopPropagation()}
      onPointerOver={event=>{
        event.stopPropagation();setHovered('flip');
        document.body.style.cursor='pointer';
      }}
      onPointerOut={event=>{
        event.stopPropagation();setHovered(null);
        document.body.style.cursor='';
      }}
      onClick={event=>{
        event.stopPropagation();useEditor.getState().flipSelectedComponent();
      }}>
      <mesh position={[0,0.7,0]} renderOrder={24}>
        <boxGeometry args={[2.4,0.26,1.6]}/>
        <meshBasicMaterial color={hovered==='flip'?'#66ddce':'#36b4a1'}
          depthTest={false} depthWrite={false}/>
      </mesh>
      <mesh position={[0,-0.7,0]} renderOrder={24}>
        <boxGeometry args={[2.4,0.26,1.6]}/>
        <meshBasicMaterial color="#87a0b8" depthTest={false} depthWrite={false}/>
      </mesh>
      <mesh position={[0,0,0]} renderOrder={25}>
        <cylinderGeometry args={[0.13,0.13,1.3,12]}/>
        <meshBasicMaterial color="#e6f8f4" depthTest={false} depthWrite={false}/>
      </mesh>
      {[1,-1].map(sign=>
        <mesh key={sign} position={[0,sign*1.05,0]}
          rotation={sign===1?[0,0,0]:[Math.PI,0,0]} renderOrder={25}>
          <coneGeometry args={[0.44,0.62,12]}/>
          <meshBasicMaterial color={FLIP_COLOR} depthTest={false} depthWrite={false}/>
        </mesh>)}
      <mesh>
        <sphereGeometry args={[2.0,12,12]}/>
        <meshBasicMaterial transparent opacity={0} depthWrite={false} depthTest={false}/>
      </mesh>
    </group>
    {hovered === 'flip' && <Html position={[radius*0.83,2,-radius*0.83]}
      center zIndexRange={[30, 20]}>
      <span className="placement-gizmo-tooltip">Flip side</span>
    </Html>}
  </group>;
}
