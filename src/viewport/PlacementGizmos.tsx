import { useEffect, useRef } from 'react';
import { Html, Line } from '@react-three/drei';
import { FlipHorizontal2, Move, RotateCw } from 'lucide-react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { useEditor } from '../app/store';
import {
  nearestBoardHole, snapComponent,
} from '../domain/placement-validation';
import { holePosition, type BoardDefinition, type ComponentPlacement, type PhysicalFootprint } from '../domain/document';

type GestureMode = 'move' | 'rotate';
type Drag = {
  pointerId: number;
  mode: GestureMode;
  startAngle: number;
  startRotation: ComponentPlacement['rotationQuarterTurns'];
  moved: boolean;
  detach: () => void;
};

/** Screen pointer -> a flat board-plane ray intersection, never free Y motion. */
function boardPoint(
  event: PointerEvent, gl: THREE.WebGLRenderer, camera: THREE.Camera,
  y: number,
): THREE.Vector3 | null {
  const rect = gl.domElement.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right
      || event.clientY < rect.top || event.clientY > rect.bottom
      || rect.width <= 0 || rect.height <= 0) return null;
  const pointer = new THREE.Vector2(
    ((event.clientX-rect.left)/rect.width)*2-1,
    -((event.clientY-rect.top)/rect.height)*2+1,
  );
  const ray = new THREE.Raycaster();
  ray.setFromCamera(pointer, camera);
  return ray.ray.intersectPlane(
    new THREE.Plane(new THREE.Vector3(0,1,0), -y), new THREE.Vector3());
}
function angleAt(point: THREE.Vector3, center: [number,number,number]): number {
  return Math.atan2(point.z-center[2],point.x-center[0]);
}
function normalizedTurn(number: number): 0|1|2|3 {
  return ((number%4+4)%4) as 0|1|2|3;
}

/** World-space X/Z manipulation plus the single board-normal rotation axis.
 * The buttons are camera-facing (drei Html); the 3D ring/cross stay in the
 * board plane and never allow pitch, roll or translation along Y. */
export function PlacementGizmos({ componentId, placement, board, footprint }: {
  componentId: string;
  placement: ComponentPlacement;
  board: BoardDefinition;
  footprint?: PhysicalFootprint;
}) {
  const { gl, camera } = useThree();
  const gestureRef = useRef<Drag | null>(null);
  const [x,,z] = holePosition(board,placement.anchorHole);
  const y = placement.side==='top' ? 3.2 : -board.thicknessMm-3.2;
  const frameY = placement.side==='top' ? 0 : -board.thicknessMm;
  const span = footprint?.boundsMm
    ? Math.max(
      footprint.boundsMm[2]-footprint.boundsMm[0],
      footprint.boundsMm[3]-footprint.boundsMm[1],
    ) : 8;
  const radius = Math.max(7, Math.min(38,span*0.62+4));

  useEffect(() => () => { gestureRef.current?.detach(); gestureRef.current=null; }, []);

  const start = (mode: GestureMode, event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button!==0) return;
    event.preventDefault();
    event.stopPropagation();
    gestureRef.current?.detach();
    if (!useEditor.getState().beginPlacementGesture(componentId,mode)) return;
    const initial = boardPoint(event.nativeEvent,gl,camera,frameY);
    const center: [number,number,number] = [x,frameY,z];
    const initialAngle = initial ? angleAt(initial,center) : 0;
    const baseRotation = placement.rotationQuarterTurns;

    const onMove = (native: PointerEvent) => {
      const drag = gestureRef.current;
      if (!drag || drag.pointerId!==native.pointerId) return;
      const state = useEditor.getState();
      if (!state.placementGesture) { drag.detach(); gestureRef.current=null; return; }
      const point = boardPoint(native,gl,camera,frameY);
      if (!point) {
        state.updatePlacementGesture(null);
        return;
      }
      drag.moved=true;
      if (mode==='move') {
        const candidate = snapComponent(board,componentId,point.x,point.z,
          placement.side,baseRotation);
        state.updatePlacementGesture(candidate);
      } else {
        const radians = angleAt(point,center)-initialAngle;
        const delta = Math.round(radians/(Math.PI/2));
        state.updatePlacementGesture({
          ...placement,
          rotationQuarterTurns: normalizedTurn(baseRotation+delta),
        });
      }
    };
    const onUp = (native: PointerEvent) => {
      const drag = gestureRef.current;
      if (!drag || native.pointerId!==drag.pointerId) return;
      drag.detach();
      gestureRef.current=null;
      if (native.type==='pointercancel') useEditor.getState().cancelPlacementGesture();
      else useEditor.getState().commitPlacementGesture();
    };
    const cleanup = () => {
      window.removeEventListener('pointermove',onMove);
      window.removeEventListener('pointerup',onUp);
      window.removeEventListener('pointercancel',onUp);
    };
    gestureRef.current={
      pointerId:event.pointerId,mode,startAngle:initialAngle,
      startRotation:baseRotation,moved:false,detach:cleanup,
    };
    window.addEventListener('pointermove',onMove);
    window.addEventListener('pointerup',onUp);
    window.addEventListener('pointercancel',onUp);
  };

  const strokeY = placement.side==='top' ? 0.3 : -board.thicknessMm-0.3;
  return <>
    <Line points={[[x-radius*0.6,strokeY,z],[x+radius*0.6,strokeY,z]]}
      color="#dd6e64" lineWidth={2} depthTest={false}/>
    <Line points={[[x,strokeY,z-radius*0.6],[x,strokeY,z+radius*0.6]]}
      color="#588ce0" lineWidth={2} depthTest={false}/>
    <mesh position={[x,strokeY,z]} rotation={[-Math.PI/2,0,0]} renderOrder={12}>
      <ringGeometry args={[radius-0.13,radius+0.13,96]}/>
      <meshBasicMaterial color="#e1a242" transparent opacity={0.95}
        side={THREE.DoubleSide} depthTest={false} depthWrite={false}/>
    </mesh>
    <Html position={[x,y,z]} center distanceFactor={14} zIndexRange={[30,20]}
      prepend>
      <div className="placement-gizmo-controls"
        onContextMenu={event=>event.preventDefault()}>
        <button type="button" className="placement-gizmo-move"
          title="Drag to move along board X/Z" aria-label="Move component on board"
          onPointerDown={event=>start('move',event)}>
          <Move size={15}/>
        </button>
        <button type="button" className="placement-gizmo-rotate"
          title="Drag to rotate around board normal in 90° increments"
          aria-label="Rotate component around board normal"
          onPointerDown={event=>start('rotate',event)}>
          <RotateCw size={15}/>
        </button>
        <button type="button" className="placement-gizmo-flip"
          title="Flip component to the other board face"
          aria-label="Flip component to other side"
          onPointerDown={event=>event.stopPropagation()}
          onClick={event=>{
            event.stopPropagation();
            useEditor.getState().flipSelectedComponent();
          }}>
          <FlipHorizontal2 size={15}/>
        </button>
      </div>
    </Html>
  </>;
}
