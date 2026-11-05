import { useMemo, useRef, useState } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { useEditor } from '../app/store';
import {
  axisFor, extendPoint, projectRayToAxis, stepSize,
  type ExtrusionDirection, type Vec3,
} from '../domain/geometry';
import type { WirePath } from '../domain/document';

const DIRECTIONS: ExtrusionDirection[] = ['forward', 'left', 'right', 'up', 'down'];

export function WireSegment({ start, end, color = '#ec9d62', onClick }: {
  start: Vec3; end: Vec3; color?: string; onClick?: () => void;
}) {
  const transform = useMemo(() => {
    const a = new THREE.Vector3(...start);
    const b = new THREE.Vector3(...end);
    const delta = b.clone().sub(a);
    const length = delta.length();
    const quaternion = new THREE.Quaternion()
      .setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    return { midpoint: a.add(b).multiplyScalar(0.5), length, quaternion };
  }, [start, end]);

  if (transform.length < 1e-6) return null;
  return (
    <mesh
      position={transform.midpoint}
      quaternion={transform.quaternion}
      scale={[1, transform.length, 1]}
      onClick={onClick ? (event) => { event.stopPropagation(); onClick(); } : undefined}
    >
      <cylinderGeometry args={[0.27, 0.27, 1, 12]} />
      <meshStandardMaterial color={color} roughness={0.5} metalness={0.1} />
    </mesh>
  );
}

function WireMesh({ wire, selected }: { wire: WirePath; selected: boolean }) {
  const selectWire = useEditor((s) => s.selectWire);
  return (
    <group>
      {wire.points.slice(1).map((point, i) => (
        <WireSegment
          key={i}
          start={wire.points[i]}
          end={point}
          color={selected ? '#ffd09b' : '#e78e58'}
          onClick={() => selectWire(wire.id)}
        />
      ))}
      <mesh position={wire.points[wire.points.length - 1]}>
        <sphereGeometry args={[0.35, 12, 10]} />
        <meshBasicMaterial color={selected ? '#ffe9b0' : '#e78e58'} />
      </mesh>
    </group>
  );
}

function DirectionHandle({ wire, direction }: {
  wire: WirePath; direction: ExtrusionDirection;
}) {
  const drag = useRef(false);
  const stepsRef = useRef(0);
  const [preview, setPreview] = useState(0);
  const extendActiveWire = useEditor((s) => s.extendActiveWire);
  const pitch = useEditor((s) => s.document.board.pitchMm);
  const origin = wire.points[wire.points.length - 1];
  const axis = axisFor(direction, wire.heading);
  const step = stepSize(direction, pitch);
  const arrowLength = direction === 'up' || direction === 'down' ? 2.2 : 3.2;
  const arrowQuaternion = useMemo(
    () => new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), new THREE.Vector3(...axis),
    ), [axis[0], axis[1], axis[2]],
  );
  const displayColor = direction === 'up' || direction === 'down'
    ? '#e8b96d' : direction === 'forward' ? '#69dfb6' : '#8cbaf4';

  function updatePreview(event: ThreeEvent<PointerEvent>) {
    if (!drag.current) return;
    event.stopPropagation();
    const ray = event.ray;
    const amount = projectRayToAxis(
      [ray.origin.x, ray.origin.y, ray.origin.z],
      [ray.direction.x, ray.direction.y, ray.direction.z],
      origin, axis,
    );
    const steps = Math.max(1, Math.min(32, Math.round(amount / step)));
    const candidate = extendPoint(origin, wire.heading, direction, steps, pitch);
    stepsRef.current = candidate ? steps : 0;
    setPreview(stepsRef.current);
  }

  function finish(event: ThreeEvent<PointerEvent>) {
    event.stopPropagation();
    if (!drag.current) return;
    drag.current = false;
    if (stepsRef.current > 0) extendActiveWire(direction, stepsRef.current);
    stepsRef.current = 0;
    setPreview(0);
    try { (event.target as Element | null)?.releasePointerCapture(event.pointerId); } catch { /* pointer already released */ }
  }

  const previewPoint = preview > 0
    ? extendPoint(origin, wire.heading, direction, preview, pitch) : null;
  const axisVector = new THREE.Vector3(...axis);
  const stem = axisVector.clone().multiplyScalar(arrowLength * 0.5);
  const tip = axisVector.clone().multiplyScalar(arrowLength);

  return (
    <group position={origin}>
      <mesh
        position={stem}
        quaternion={arrowQuaternion}
        onPointerDown={(event) => {
          event.stopPropagation();
          (event.target as Element | null)?.setPointerCapture(event.pointerId);
          drag.current = true;
          stepsRef.current = 1;
          setPreview(1);
        }}
        onPointerMove={updatePreview}
        onPointerUp={finish}
        onPointerCancel={finish}
      >
        <cylinderGeometry args={[0.18, 0.18, arrowLength, 10]} />
        <meshBasicMaterial color={displayColor} depthTest={false} />
      </mesh>
      <mesh
        position={tip}
        quaternion={arrowQuaternion}
        onPointerDown={(event) => {
          event.stopPropagation();
          (event.target as Element | null)?.setPointerCapture(event.pointerId);
          drag.current = true;
          stepsRef.current = 1;
          setPreview(1);
        }}
        onPointerMove={updatePreview}
        onPointerUp={finish}
        onPointerCancel={finish}
      >
        <coneGeometry args={[0.5, 0.9, 12]} />
        <meshBasicMaterial color={displayColor} depthTest={false} />
      </mesh>
      {previewPoint && <WireSegment
        start={[0, 0, 0]}
        end={[previewPoint[0] - origin[0], previewPoint[1] - origin[1], previewPoint[2] - origin[2]]}
        color="#f3d89f"
      />}
    </group>
  );
}

export function Wires() {
  const wires = useEditor((s) => s.document.wires);
  const activeId = useEditor((s) => s.activeWireId);
  const selectedId = useEditor((s) => s.selectedWireId);
  const active = wires.find((wire) => wire.id === activeId);

  return (
    <>
      {wires.map((wire) => <WireMesh
        key={wire.id}
        wire={wire}
        selected={wire.id === selectedId}
      />)}
      {active && <group key={active.id}>
        {DIRECTIONS.map((direction) =>
          <DirectionHandle key={direction} wire={active} direction={direction} />)}
      </group>}
    </>
  );
}
