import { useEffect, useMemo, useRef, useState } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useEditor } from '../app/store';
import { axisFor, type ExtrusionDirection, type Vec3 } from '../domain/geometry';
import { dragWireRoute } from '../domain/route-drag';
import { routeSegments, wireDiameter } from '../domain/wire-route';
import { splitWireNearHandle } from '../domain/wire-render';
import type { BoardDefinition, WirePath } from '../domain/document';

/**
 * Exactly four coloured extrusion arrows: two lateral, two vertical.
 * The highlighted wire tip itself is grabbed to continue/retract straight
 * ahead. A straight endpoint drag needs no misleading one-way arrow.
 */
const ARROWS: ExtrusionDirection[] = ['left', 'right', 'up', 'down'];

const AXIS_COLORS: Record<string, string> = {
  left: '#0078FF',
  right: '#0078FF',
  up: '#21C55D',
  down: '#FF8500',
  straight: '#00B8FF',
};

const OUTLINE_COLOR = '#15202E';

interface WireSegmentProps {
  start: Vec3;
  end: Vec3;
  color?: string;
  radius?: number;
  opacity?: number;
  onClick?: () => void;
}

/** SolidWorks-style dark silhouettes from a slightly enlarged backface shell. */
export function WireSegment({
  start, end, color = '#F66B2F', radius = 0.27, opacity = 1, onClick,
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
      <mesh scale={[radius * 1.15, transform.length + 0.014, radius * 1.15]}
        onClick={onClick ? (event) => { event.stopPropagation(); onClick(); } : undefined}>
        <cylinderGeometry args={[1, 1, 1, 16]} />
        <meshBasicMaterial color={OUTLINE_COLOR} side={THREE.BackSide}
          transparent={opacity < 1} opacity={opacity < 1 ? Math.max(0.28, opacity - 0.15) : 1}
          depthWrite={opacity >= 1} />
      </mesh>
      <mesh scale={[radius, transform.length, radius]}
        onClick={onClick ? (event) => { event.stopPropagation(); onClick(); } : undefined}>
        <cylinderGeometry args={[1, 1, 1, 16]} />
        <meshStandardMaterial color={color} roughness={0.42} metalness={0.06}
          emissive={color} emissiveIntensity={0.12}
          transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} />
      </mesh>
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
function SolderedTerminations({ wire, board }: { wire: WirePath; board: BoardDefinition }) {
  const occupied = new Map<string, { column: number; row: number }>();
  for (const hole of [wire.start.hole, ...(wire.throughHoles ?? []).map(joint => joint.hole)]) {
    occupied.set(`${hole.column}:${hole.row}`, hole);
  }
  const solderRadius = Math.min(board.padOuterRadiusMm * 0.83, board.holeRadiusMm + 0.3);
  const barrelRadius = board.holeRadiusMm * 0.96;

  return (
    <group>
      {Array.from(occupied.values()).map(hole => {
        const x = (hole.column - (board.columns - 1) / 2) * board.pitchMm;
        const z = (hole.row - (board.rows - 1) / 2) * board.pitchMm;
        return (
          <group key={`${hole.column}:${hole.row}`} position={[x, 0, z]}>
            <mesh position={[0, -board.thicknessMm / 2, 0]}>
              <cylinderGeometry args={[barrelRadius, barrelRadius, board.thicknessMm + 0.20, 24]} />
              <meshStandardMaterial color="#C9CDD4" metalness={0.76} roughness={0.31} />
            </mesh>
            <mesh position={[0, 0.09, 0]} scale={[solderRadius, 0.145, solderRadius]}>
              <sphereGeometry args={[1, 24, 12]} />
              <meshStandardMaterial color="#CBCFD6" metalness={0.81} roughness={0.28} />
            </mesh>
            <mesh position={[0, -board.thicknessMm - 0.09, 0]}
              scale={[solderRadius, 0.145, solderRadius]}>
              <sphereGeometry args={[1, 24, 12]} />
              <meshStandardMaterial color="#CBCFD6" metalness={0.81} roughness={0.28} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function WireMesh({ wire, selected, editing, board, gizmoFocus, gizmoHovered }: {
  wire: WirePath;
  selected: boolean;
  editing: boolean;
  board: BoardDefinition;
  gizmoFocus?: Vec3;
  gizmoHovered: boolean;
}) {
  const selectWire = useEditor((s) => s.selectWire);
  const diameter = wireDiameter(wire);
  const color = selected ? '#3278FF' : '#FE7439';
  return (
    <group>
      {routeSegments(wire).flatMap(({ index, from, to }) => {
        const pieces = editing && gizmoFocus
          ? splitWireNearHandle(from, to, gizmoFocus, 2.35)
          : [{ from, to, nearHandle: false }];
        return pieces.map((piece, pieceIndex) => (
          <WireSegment key={`${index}:${pieceIndex}`} start={piece.from} end={piece.to}
            radius={diameter / 2} color={color}
            opacity={piece.nearHandle ? (gizmoHovered ? 0.42 : 0.76) : 1}
            onClick={() => { if (!editing) selectWire(wire.id); }} />
        ));
      })}
      <SolderedTerminations wire={wire} board={board} />
      {!editing && (
        <mesh position={wire.points[wire.points.length - 1]}
          onClick={(event) => { event.stopPropagation(); selectWire(wire.id); }}>
          <sphereGeometry args={[diameter * 0.64, 16, 12]} />
          <meshStandardMaterial color={color} roughness={0.4} />
        </mesh>
      )}
    </group>
  );
}

type HandleDirection = ExtrusionDirection | 'straight';

function GizmoHandle({ wire, direction, board, onPreview, onHover }: {
  wire: WirePath;
  direction: HandleDirection;
  board: BoardDefinition;
  onPreview: (wire: WirePath | null) => void;
  onHover: (hovered: boolean) => void;
}) {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const original = wire.points[wire.points.length - 1];
  const straight = direction === 'straight';
  const axis: Vec3 = straight ? [wire.heading[0], 0, wire.heading[1]]
    : axisFor(direction, wire.heading);
  const vertical = Math.abs(axis[1]) > 0.5;
  const stepMm = vertical ? wireDiameter(wire) : board.pitchMm;
  // All four handles share the exact 3D wire endpoint. Up and down travel
  // along its real vertical axis, not off to the side of the conductor.
  const visualOffset: Vec3 = [0, 0, 0];
  const arrowLength = vertical ? 2.0 : 2.6;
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
  const opacity = active ? 1 : 0.84;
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
    (event.target as Element | null)?.setPointerCapture(event.pointerId);
    dragging.current = true;
    originalMouse.current = { x: event.clientX, y: event.clientY };
    calculateScreenStep();
    candidateRef.current = null;
    onPreview(null);
    setHovered(true);
    onHover(true);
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
    if (commit && candidateRef.current) commitWireDrag(candidateRef.current);
    candidateRef.current = null;
    onPreview(null);
    setHovered(false);
    onHover(false);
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
        onHover(true);
        document.body.style.cursor = 'grab';
      }
    },
    onPointerOut: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      if (!dragging.current) {
        setHovered(false);
        onHover(false);
        document.body.style.cursor = '';
      }
    },
    onClick: (event: ThreeEvent<MouseEvent>) => event.stopPropagation(),
  };

  if (straight) {
    return (
      <group position={original} {...events}>
        <mesh>
          <sphereGeometry args={[active ? 0.53 : 0.43, 18, 12]} />
          <meshBasicMaterial color={color} transparent opacity={active ? 0.98 : 0.78}
            depthTest={false} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.72, 16, 12]} />
          <meshBasicMaterial transparent opacity={0.001} depthWrite={false}
            depthTest={false} />
        </mesh>
      </group>
    );
  }

  const offset = new THREE.Vector3(...visualOffset);
  const vector = new THREE.Vector3(...axis);
  const center = vector.clone().multiplyScalar(arrowLength * 0.5 + 0.16).add(offset);
  const tip = vector.clone().multiplyScalar(arrowLength + 0.16).add(offset);

  return (
    <group position={original} {...events}>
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

export function Wires() {
  const wires = useEditor((state) => state.document.wires);
  const board = useEditor((state) => state.document.board);
  const activeId = useEditor((state) => state.activeWireId);
  const selectedId = useEditor((state) => state.selectedWireId);
  const active = wires.find(wire => wire.id === activeId);
  const [preview, setPreview] = useState<WirePath | null>(null);
  const [hoveredHandle, setHoveredHandle] = useState<HandleDirection | null>(null);
  useEffect(() => { setHoveredHandle(null); setPreview(null); }, [activeId]);

  return (
    <>
      {wires.map((wire) => {
        const editing = wire.id === activeId;
        const renderWire = editing && preview?.id === wire.id ? preview : wire;
        return <WireMesh key={wire.id} wire={renderWire} board={board}
          selected={wire.id === selectedId} editing={editing}
          gizmoFocus={editing ? active?.points[active.points.length - 1] : undefined}
          gizmoHovered={hoveredHandle !== null} />;
      })}
      {active && (
        <group key={active.id}>
          {ARROWS.map((direction) =>
            <GizmoHandle key={direction} wire={active} direction={direction}
              board={board} onPreview={setPreview}
              onHover={value => setHoveredHandle(current =>
                value ? direction : current === direction ? null : current)} />)}
          <GizmoHandle key="straight" wire={active} direction="straight"
            board={board} onPreview={setPreview}
            onHover={value => setHoveredHandle(current =>
              value ? 'straight' : current === 'straight' ? null : current)} />
        </group>
      )}
    </>
  );
}
