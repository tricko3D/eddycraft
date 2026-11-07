import { useEffect, useMemo, useRef, useState } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useEditor } from '../app/store';
import { axisFor, type ExtrusionDirection, type Vec3 } from '../domain/geometry';
import { dragWireRoute } from '../domain/route-drag';
import { routeSegments, wireDiameter } from '../domain/wire-route';
import { previewWirePieces } from '../domain/wire-render';
import { solderedHoleSites } from '../domain/solder';
import type { BoardDefinition, WirePath } from '../domain/document';
import type { AssemblyDisplayStyle } from '../app/assembly-view-settings';

/** Six clearly visible endpoint-axis arrows, each handle supports signed drag. */
const ARROWS: ExtrusionDirection[] = ['forward', 'backward', 'left', 'right', 'up', 'down'];

const AXIS_COLORS: Record<string, string> = {
  left: '#0078FF',
  right: '#0078FF',
  up: '#21C55D',
  down: '#FF8500',
  forward: '#00B8FF',
  backward: '#D855F7',
};

const OUTLINE_COLOR = '#15202E';
function WireSurfaceMaterial({displayStyle,color,metal=false}:{
  displayStyle:AssemblyDisplayStyle;color:string;metal?:boolean;
}) {
  if(displayStyle==='shaded') return <meshStandardMaterial color={color}
    roughness={metal?0.28:0.42} metalness={metal?0.77:0.06}
    emissive={metal?undefined:color} emissiveIntensity={metal?0:0.12}/>;
  if(displayStyle==='unshaded') return <meshBasicMaterial color={color}/>;
  if(displayStyle==='wireframe') return <meshBasicMaterial color={color} wireframe/>;
  return <meshBasicMaterial color={color} transparent opacity={0.27}
    depthWrite={false} side={THREE.DoubleSide}/>;
}


/** Screen-independent black helical hatch: wraps the cylinder rather than
 * drawing flat screen-space lines. Only uncommitted new material uses it. */
const HATCH_VERTEX = `
varying vec2 vHatchUv;
void main() {
  vHatchUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const HATCH_FRAGMENT = `
varying vec2 vHatchUv;
uniform float uLengthMm;
void main() {
  // Four diagonal crossings around the circumference, spaced in millimetres.
  float bands = max(uLengthMm / 2.4, 0.35) * 4.0;
  float phase = fract(vHatchUv.y * bands + vHatchUv.x * 4.0);
  float ink = 1.0 - smoothstep(0.18, 0.235, phase);
  if (ink < 0.01) discard;
  gl_FragColor = vec4(0.018, 0.027, 0.043, 0.94 * ink);
}
`;

interface WireSegmentProps {
  start: Vec3;
  end: Vec3;
  color?: string;
  radius?: number;
  construction?: boolean;
  displayStyle?:AssemblyDisplayStyle;
  onClick?: () => void;
}

/** SolidWorks-style dark silhouettes from a slightly enlarged backface shell. */
export function WireSegment({
  start, end, color = '#F66B2F', radius = 0.27, construction = false,
  displayStyle='shaded', onClick,
}: WireSegmentProps) {
  const transform = useMemo(() => {
    const startVector = new THREE.Vector3(...start);
    const delta = new THREE.Vector3(...end).sub(startVector);
    const length = delta.length();
    const quaternion = new THREE.Quaternion()
      .setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    return {
      center: startVector.add(new THREE.Vector3(...end)).multiplyScalar(0.5),
      length,
      quaternion,
    };
  }, [start, end]);

  if (transform.length < 1e-6) return null;

  return (
    <group position={transform.center} quaternion={transform.quaternion}>
      {(displayStyle==='shaded'||displayStyle==='transparent-edges') &&
        <mesh scale={[radius * 1.15, transform.length + 0.014, radius * 1.15]}
          onClick={onClick ? (event) => { event.stopPropagation(); onClick(); } : undefined}>
          <cylinderGeometry args={[1, 1, 1, 16]} />
          <meshBasicMaterial color={OUTLINE_COLOR} side={THREE.BackSide}
            transparent={displayStyle==='transparent-edges'}
            opacity={displayStyle==='transparent-edges'?0.70:1}/>
        </mesh>}
      <mesh scale={[radius, transform.length, radius]}
        onClick={onClick ? (event) => { event.stopPropagation(); onClick(); } : undefined}>
        <cylinderGeometry args={[1, 1, 1, 16]} />
        <WireSurfaceMaterial displayStyle={displayStyle} color={color}/>
      </mesh>
      {construction && (
        <mesh scale={[radius * 1.025, transform.length, radius * 1.025]} renderOrder={3}>
          <cylinderGeometry args={[1, 1, 1, 24]} />
          <shaderMaterial
            vertexShader={HATCH_VERTEX} fragmentShader={HATCH_FRAGMENT}
            uniforms={{ uLengthMm: { value: transform.length } }}
            transparent depthWrite={false} depthTest side={THREE.FrontSide}
          />
        </mesh>
      )}
    </group>
  );
}

/**
 * A perfboard hole is not plated. Every wire has a soldered starting anchor,
 * and every explicit pass-through is soldered. A small metal barrel fills the
 * bore, while flattened solder fillets cap BOTH copper pads. Duplicate hole
 * references are merged, so the start can also be an exit without stacking
 * artificial solder geometry.
 */
function SolderedTerminations({wire,board,displayStyle}:{
  wire:WirePath;board:BoardDefinition;displayStyle:AssemblyDisplayStyle;
}) {
  const occupied = solderedHoleSites(wire);
  const solderRadius = Math.min(board.padOuterRadiusMm * 0.83, board.holeRadiusMm + 0.3);
  const barrelRadius = board.holeRadiusMm * 0.96;

  return (
    <group>
      {occupied.map(hole => {
        const x = (hole.column - (board.columns - 1) / 2) * board.pitchMm;
        const z = (hole.row - (board.rows - 1) / 2) * board.pitchMm;
        return (
          <group key={`${hole.column}:${hole.row}`} position={[x, 0, z]}>
            <mesh position={[0, -board.thicknessMm / 2, 0]}>
              <cylinderGeometry args={[barrelRadius, barrelRadius, board.thicknessMm + 0.20, 24]} />
              <WireSurfaceMaterial displayStyle={displayStyle} color="#C9CDD4" metal/>
            </mesh>
            <mesh position={[0, 0.09, 0]} scale={[solderRadius, 0.145, solderRadius]}>
              <sphereGeometry args={[1, 24, 12]} />
              <WireSurfaceMaterial displayStyle={displayStyle} color="#CBCFD6" metal/>
            </mesh>
            <mesh position={[0, -board.thicknessMm - 0.09, 0]}
              scale={[solderRadius, 0.145, solderRadius]}>
              <sphereGeometry args={[1, 24, 12]} />
              <WireSurfaceMaterial displayStyle={displayStyle} color="#CBCFD6" metal/>
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function WireMesh({ wire, originalWire, selected, editing, board, displayStyle }: {
  wire: WirePath;
  originalWire?: WirePath;
  selected: boolean;
  editing: boolean;
  board: BoardDefinition;
  displayStyle:AssemblyDisplayStyle;
}) {
  const selectWire = useEditor((s) => s.selectWire);
  const diameter = wireDiameter(wire);
  const color = selected ? '#3278FF' : '#FE7439';
  return (
    <group>
      {(originalWire
        ? previewWirePieces(originalWire, wire)
        : routeSegments(wire).map(({ from, to }) => ({ from, to, construction: false }))
      ).map((piece, index) => (
        <WireSegment key={index} start={piece.from} end={piece.to}
          radius={diameter / 2} color={color} construction={piece.construction}
          displayStyle={displayStyle}
          onClick={() => { if (!editing) selectWire(wire.id); }} />
      ))}
      <SolderedTerminations wire={wire} board={board}
        displayStyle={displayStyle}/>
      {!editing && (
        <mesh position={wire.points[wire.points.length - 1]}
          onClick={(event) => { event.stopPropagation(); selectWire(wire.id); }}>
          <sphereGeometry args={[diameter * 0.64, 16, 12]} />
          <WireSurfaceMaterial displayStyle={displayStyle} color={color}/>
        </mesh>
      )}
    </group>
  );
}

type HandleDirection = ExtrusionDirection;

function GizmoHandle({ wire, direction, board, onPreview, onDragState, muted }: {
  wire: WirePath;
  direction: HandleDirection;
  board: BoardDefinition;
  onPreview: (wire: WirePath | null) => void;
  onDragState: (dragging: boolean) => void;
  muted: boolean;
}) {
  const camera = useThree((state) => state.camera);
  const controls = useThree((state) => state.controls) as {enabled?:boolean} | null;
  const size = useThree((state) => state.size);
  const original = wire.points[wire.points.length - 1];
  const handleGroup=useRef<THREE.Group>(null);
  const axis: Vec3 = axisFor(direction, wire.heading);
  const vertical = Math.abs(axis[1]) > 0.5;
  const stepMm = vertical ? wireDiameter(wire) : board.pitchMm;
  // All four handles share the exact 3D wire endpoint. Up and down travel
  // along its real vertical axis, not off to the side of the conductor.
  const visualOffset: Vec3 = [0, 0, 0];
  const arrowLength = vertical ? 2.0 : 2.6;
  useFrame(()=>{
    // Screen-space prominence stays consistent across camera zoom; the wire
    // route itself and its movement distances remain in physical millimetres.
    const center=new THREE.Vector3(...original);
    const distance=camera.position.distanceTo(center);
    const height=Math.max(1,size.height);
    const mmPerPixel=camera instanceof THREE.PerspectiveCamera
      ?2*distance*Math.tan(THREE.MathUtils.degToRad(camera.fov)*.5)/
        Math.max(.01,camera.zoom)/height
      :camera instanceof THREE.OrthographicCamera
        ?(camera.top-camera.bottom)/Math.max(.01,camera.zoom)/height
        :distance*.001;
    const scale=THREE.MathUtils.clamp(29*mmPerPixel/
      Math.max(.8,arrowLength),.82,5.2);
    handleGroup.current?.scale.setScalar(scale);
  });
  const arrowQuaternion = useMemo(
    () => new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), new THREE.Vector3(...axis),
    ), [axis[0], axis[1], axis[2]],
  );

  const dragging = useRef(false);
  const originalMouse = useRef({ x: 0, y: 0 });
  const screenStep = useRef({ x: 1, y: 0 });
  const candidateRef = useRef<WirePath | null>(null);
  const [hovered, setHovered] = useState(false);
  const commitWireDrag = useEditor((state) => state.commitWireDrag);

  const color = AXIS_COLORS[direction];
  const active = hovered || dragging.current;
  // The held axis remains prominent; all others fade immediately on pointer-down.
  const opacity = muted ? 0.075 : active ? 1 : 0.84;
  const shaftRadius = active ? 0.21 : 0.14;
  const coneRadius = active ? 0.47 : 0.38;
  const highlightColor = active ? '#102948' : '#1D3857';

  function projectPoint(point: Vec3) {
    camera.updateMatrixWorld();
    const projected = new THREE.Vector3(...point).project(camera);
    return {
      x: (projected.x + 1) * size.width / 2,
      y: (1 - projected.y) * size.height / 2,
    };
  }

  function calculateScreenStep() {
    const from = projectPoint(original);
    const to = projectPoint([
      original[0] + axis[0] * stepMm,
      original[1] + axis[1] * stepMm,
      original[2] + axis[2] * stepMm,
    ]);
    let dx = to.x - from.x;
    let dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    if (length < 9 || !Number.isFinite(length)) {
      if (length >= 1) {
        dx = dx / length * 10;
        dy = dy / length * 10;
      } else if (vertical) {
        dx = 0;
        dy = axis[1] > 0 ? -10 : 10;
      } else {
        dx = axis[0] < 0 || axis[2] < 0 ? -12 : 12;
        dy = 0;
      }
    }
    screenStep.current = { x: dx, y: dy };
  }

  function begin(event: ThreeEvent<PointerEvent>) {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.nativeEvent.preventDefault();
    // OrbitControls listens to the same canvas pointer stream. Disable it
    // immediately, even before the drag state propagates through React.
    if (controls) controls.enabled = false;
    try { (event.target as Element | null)?.setPointerCapture(event.pointerId); }
    catch { /* Not all WebViews support capture for synthetic 3D targets. */ }
    dragging.current = true;
    onDragState(true);
    originalMouse.current = { x: event.clientX, y: event.clientY };
    calculateScreenStep();
    candidateRef.current = null;
    onPreview(null);
    setHovered(true);
    document.body.style.cursor = 'grabbing';
  }

  function move(event: ThreeEvent<PointerEvent>) {
    if (!dragging.current) return;
    event.stopPropagation();
    const sx = screenStep.current.x;
    const sy = screenStep.current.y;
    const dx = event.clientX - originalMouse.current.x;
    const dy = event.clientY - originalMouse.current.y;
    const steps = Math.max(-150, Math.min(150,
      Math.round((dx * sx + dy * sy) / (sx * sx + sy * sy))));
    const candidate = steps === 0 ? null : dragWireRoute(wire, axis, steps, board);
    candidateRef.current = candidate;
    onPreview(candidate);
  }

  function end(event: ThreeEvent<PointerEvent>, commit: boolean) {
    event.stopPropagation();
    if (!dragging.current) return;
    dragging.current = false;
    onDragState(false);
    if (commit && candidateRef.current) commitWireDrag(candidateRef.current);
    candidateRef.current = null;
    onPreview(null);
    setHovered(false);
    document.body.style.cursor = '';
    try { (event.target as Element | null)?.releasePointerCapture(event.pointerId); }
    catch { /* Pointer capture may have already ended */ }
  }

  const events = {
    onPointerDown: begin,
    onPointerMove: move,
    onPointerUp: (event: ThreeEvent<PointerEvent>) => end(event, true),
    onPointerCancel: (event: ThreeEvent<PointerEvent>) => end(event, false),
    onPointerOver: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      if (!dragging.current) {
        setHovered(true);
        document.body.style.cursor = 'grab';
      }
    },
    onPointerOut: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      if (!dragging.current) {
        setHovered(false);
        document.body.style.cursor = '';
      }
    },
    onClick: (event: ThreeEvent<MouseEvent>) => event.stopPropagation(),
  };

  const offset = new THREE.Vector3(...visualOffset);
  const vector = new THREE.Vector3(...axis);
  const center = vector.clone().multiplyScalar(arrowLength * 0.5 + 0.16).add(offset);
  const tip = vector.clone().multiplyScalar(arrowLength + 0.16).add(offset);

  return (
    <group ref={handleGroup} position={original} {...(muted ? {} : events)}>
      <mesh position={center} quaternion={arrowQuaternion} renderOrder={8}>
        <cylinderGeometry args={[shaftRadius, shaftRadius, arrowLength, 12]} />
        <meshBasicMaterial color={color} transparent opacity={opacity}
          depthTest={false} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh position={tip} quaternion={arrowQuaternion} renderOrder={9}>
        <coneGeometry args={[coneRadius, active ? 0.84 : 0.72, 16]} />
        <meshBasicMaterial color={color} transparent opacity={opacity}
          depthTest={false} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh position={center} quaternion={arrowQuaternion}>
        <cylinderGeometry args={[0.38, 0.38, arrowLength, 10]} />
        <meshBasicMaterial transparent opacity={0.001} depthTest={false} depthWrite={false} />
      </mesh>
      <mesh position={tip} quaternion={arrowQuaternion}>
        <sphereGeometry args={[0.54, 12, 10]} />
        <meshBasicMaterial transparent opacity={0.001} depthTest={false} depthWrite={false} />
      </mesh>
      {active && <mesh position={tip} quaternion={arrowQuaternion}>
        <coneGeometry args={[coneRadius * 1.04, 0.8, 12]} />
        <meshBasicMaterial color={highlightColor} transparent opacity={0.06}
          depthTest={false} depthWrite={false} />
      </mesh>}
    </group>
  );
}

export function Wires({displayStyle='shaded'}:{
  displayStyle?:AssemblyDisplayStyle;
}) {
  const wires = useEditor((state) => state.document.wires);
  const board = useEditor((state) => state.document.board);
  const activeId = useEditor((state) => state.activeWireId);
  const selectedId = useEditor((state) => state.selectedWireId);
  const active = wires.find(wire => wire.id === activeId);
  const setWireHandleDragging=useEditor(state=>state.setWireHandleDragging);
  const [preview, setPreview] = useState<WirePath | null>(null);
  const [draggingHandle, setDraggingHandle] = useState<HandleDirection | null>(null);
  useEffect(() => {
    setDraggingHandle(null);
    setPreview(null);
    return () => {
      // Finishing/deleting a wire mid-gesture must never strand OrbitControls.
      useEditor.getState().setWireHandleDragging(false);
    };
  }, [activeId]);

  return (
    <>
      {wires.map((wire) => {
        const editing = wire.id === activeId;
        const renderWire = editing && preview?.id === wire.id ? preview : wire;
        return <WireMesh key={wire.id} wire={renderWire} board={board}
          originalWire={editing && renderWire !== wire ? wire : undefined}
          selected={wire.id === selectedId} editing={editing}
          displayStyle={displayStyle}/>;
      })}
      {active && (
        <group key={active.id}>
          {ARROWS.map((direction) =>
            <GizmoHandle key={direction} wire={active} direction={direction}
              board={board} onPreview={setPreview}
              muted={draggingHandle !== null && draggingHandle !== direction}
              onDragState={value => {
                setWireHandleDragging(value);
                setDraggingHandle(current =>
                  value ? direction : current === direction ? null : current);
              }} />)}

        </group>
      )}
    </>
  );
}
