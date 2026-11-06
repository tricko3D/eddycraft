import { useMemo, useRef, useState } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { useEditor } from '../app/store';
import {
  axisFor, minimumWireCenterHeight, projectRayToAxis, stepSize,
  type ExtrusionDirection, type Vec3,
} from '../domain/geometry';
import { adjustWireRoute, routeSegments, wireDiameter } from '../domain/wire-route';
import type { WirePath } from '../domain/document';

const DIRECTIONS: ExtrusionDirection[] = ['forward', 'left', 'right', 'up', 'down'];

export function WireSegment({ start, end, color = '#cc7540', radius = 0.27, onClick }: {
  start: Vec3; end: Vec3; color?: string; radius?: number; onClick?: () => void;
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
      <cylinderGeometry args={[radius, radius, 1, 12]} />
      <meshStandardMaterial color={color} roughness={0.5} metalness={0.1} />
    </mesh>
  );
}

function WireMesh({ wire, selected, previewing }: {
  wire: WirePath; selected: boolean; previewing: boolean;
}) {
  const selectWire = useEditor((s) => s.selectWire);
  const diameter = wireDiameter(wire);
  return (
    <group>
      {routeSegments(wire).map(({ index, from, to }) => (
        <WireSegment
          key={index}
          start={from}
          end={to}
          radius={diameter / 2}
          color={selected ? '#2b70e8' : '#cc7540'}
          onClick={() => { if (!previewing) selectWire(wire.id); }}
        />
      ))}
      <mesh position={wire.points[wire.points.length - 1]}
        onClick={(event) => { event.stopPropagation(); if (!previewing) selectWire(wire.id); }}>
        <sphereGeometry args={[diameter * 0.64, 12, 10]} />
        <meshBasicMaterial color={selected ? '#3977e8' : '#d8884b'} />
      </mesh>
    </group>
  );
}

function DirectionHandle({ wire, direction, onPreview }: {
  wire: WirePath;
  direction: ExtrusionDirection;
  onPreview: (wire: WirePath | null) => void;
}) {
  const dragging = useRef(false);
  const startProjection = useRef(0);
  const stepsRef = useRef(0);
  const [hovered, setHovered] = useState(false);
  const extendActiveWire = useEditor((s) => s.extendActiveWire);
  const pitch = useEditor((s) => s.document.board.pitchMm);
  const origin = wire.points[wire.points.length - 1];
  const axis = axisFor(direction, wire.heading);
  const step = stepSize(direction, pitch, wireDiameter(wire));
  const arrowLength = direction === 'down'
    ? Math.max(0.38, Math.min(1.8, origin[1] - minimumWireCenterHeight(wireDiameter(wire)) - 0.02))
    : direction === 'up' ? 1.9 : 2.6;

  const arrowQuaternion = useMemo(
    () => new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), new THREE.Vector3(...axis),
    ), [axis[0], axis[1], axis[2]],
  );

  const displayColor = direction === 'up' || direction === 'down'
    ? '#c79536' : direction === 'forward' ? '#358e77' : '#517fc1';
  const axisVector = new THREE.Vector3(...axis);
  const stem = axisVector.clone().multiplyScalar(arrowLength * 0.5);
  const tip = axisVector.clone().multiplyScalar(arrowLength);
  const thickness = hovered || dragging.current ? 0.17 : 0.095;
  const coneRadius = hovered || dragging.current ? 0.43 : 0.31;
  const opacity = hovered || dragging.current ? 0.83 : 0.34;

  function projection(event: ThreeEvent<PointerEvent>) {
    return projectRayToAxis(
      [event.ray.origin.x, event.ray.origin.y, event.ray.origin.z],
      [event.ray.direction.x, event.ray.direction.y, event.ray.direction.z],
      origin, axis,
    );
  }

  function begin(event: ThreeEvent<PointerEvent>) {
    if (event.button !== 0) return;
    event.stopPropagation();
    (event.target as Element | null)?.setPointerCapture(event.pointerId);
    dragging.current = true;
    startProjection.current = projection(event);
    stepsRef.current = 0;
    setHovered(true);
    onPreview(null);
    document.body.style.cursor = 'grabbing';
  }

  function move(event: ThreeEvent<PointerEvent>) {
    if (!dragging.current) return;
    event.stopPropagation();
    const distance = projection(event) - startProjection.current;
    // Negative values ONLY retract existing aligned material, never introduce
    // an unwanted backwards segment. This is a complete-drag preview.
    const signedSteps = Math.max(-64, Math.min(64, Math.round(distance / step)));
    const candidate = signedSteps === 0
      ? null : adjustWireRoute(wire, direction, signedSteps, pitch);
    stepsRef.current = candidate ? signedSteps : 0;
    onPreview(candidate);
  }

  function release(event: ThreeEvent<PointerEvent>, commit: boolean) {
    event.stopPropagation();
    if (!dragging.current) return;
    dragging.current = false;
    if (commit && stepsRef.current !== 0) {
      extendActiveWire(direction, stepsRef.current);
    }
    stepsRef.current = 0;
    onPreview(null);
    setHovered(false);
    document.body.style.cursor = '';
    try { (event.target as Element | null)?.releasePointerCapture(event.pointerId); }
    catch { /* Pointer was already released by the browser */ }
  }

  const interaction = {
    onPointerDown: begin,
    onPointerMove: move,
    onPointerUp: (event: ThreeEvent<PointerEvent>) => release(event, true),
    onPointerCancel: (event: ThreeEvent<PointerEvent>) => release(event, false),
    onPointerOver: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      setHovered(true);
      if (!dragging.current) document.body.style.cursor = 'grab';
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

  return (
    <group position={origin}>
      <mesh position={stem} quaternion={arrowQuaternion} {...interaction}>
        <cylinderGeometry args={[thickness, thickness, arrowLength, 10]} />
        <meshBasicMaterial color={displayColor} transparent opacity={opacity}
          depthTest={false} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh position={tip} quaternion={arrowQuaternion} {...interaction}>
        <coneGeometry args={[coneRadius, Math.min(hovered ? 0.9 : 0.7, arrowLength * 0.6), 12]} />
        <meshBasicMaterial color={displayColor} transparent opacity={opacity}
          depthTest={false} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

export function Wires() {
  const wires = useEditor((s) => s.document.wires);
  const activeId = useEditor((s) => s.activeWireId);
  const selectedId = useEditor((s) => s.selectedWireId);
  const active = wires.find((wire) => wire.id === activeId);
  const [preview, setPreview] = useState<WirePath | null>(null);

  return (
    <>
      {wires.map((wire) => {
        const previewing = wire.id === activeId && preview?.id === wire.id;
        const renderWire = previewing && preview ? preview : wire;
        return <WireMesh key={wire.id} wire={renderWire}
          previewing={previewing} selected={wire.id === selectedId} />;
      })}
      {active && <group key={active.id}>
        {DIRECTIONS.map((direction) =>
          <DirectionHandle key={direction} wire={active} direction={direction}
            onPreview={setPreview} />)}
      </group>}
    </>
  );
}
