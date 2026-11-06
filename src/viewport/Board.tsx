import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useEditor } from '../app/store';
import { holePosition, type BoardDefinition, type BoardHole } from '../domain/document';

const TOP_PAD_Y = 0.045;

function BoardBody({ board }: { board: BoardDefinition }) {
  const geometry = useMemo(() => {
    const width = (board.columns + 1) * board.pitchMm;
    const depth = (board.rows + 1) * board.pitchMm;
    const shape = new THREE.Shape();
    shape.moveTo(-width / 2, -depth / 2);
    shape.lineTo(width / 2, -depth / 2);
    shape.lineTo(width / 2, depth / 2);
    shape.lineTo(-width / 2, depth / 2);
    shape.closePath();

    for (let row = 0; row < board.rows; row += 1) {
      for (let column = 0; column < board.columns; column += 1) {
        const [x, , z] = holePosition(board, { row, column });
        const hole = new THREE.Path();
        // Hole contours must be opposite winding to the outer perimeter.
        hole.absarc(x, z, board.holeRadiusMm, 0, Math.PI * 2, true);
        shape.holes.push(hole);
      }
    }

    const result = new THREE.ExtrudeGeometry(shape, {
      depth: board.thicknessMm,
      bevelEnabled: false,
      curveSegments: 12,
    });
    result.rotateX(Math.PI / 2); // local +depth -> world -Y
    result.computeVertexNormals();
    return result;
  }, [board]);

  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial color="#176b53" roughness={0.78} metalness={0.04} side={THREE.DoubleSide} />
    </mesh>
  );
}

function BoardPads({ board }: { board: BoardDefinition }) {
  const count = board.columns * board.rows;
  const top = useRef<THREE.InstancedMesh>(null);
  const bottom = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i += 1) {
      const column = i % board.columns;
      const row = Math.floor(i / board.columns);
      const [x, , z] = holePosition(board, { row, column });
      dummy.position.set(x, TOP_PAD_Y, z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.updateMatrix();
      top.current?.setMatrixAt(i, dummy.matrix);

      dummy.position.y = -board.thicknessMm - TOP_PAD_Y;
      dummy.updateMatrix();
      bottom.current?.setMatrixAt(i, dummy.matrix);
    }
    if (top.current) top.current.instanceMatrix.needsUpdate = true;
    if (bottom.current) bottom.current.instanceMatrix.needsUpdate = true;
  }, [board, count]);

  const geometry = useMemo(
    () => new THREE.RingGeometry(board.holeRadiusMm, board.padOuterRadiusMm, 24),
    [board.holeRadiusMm, board.padOuterRadiusMm],
  );
  const material = useMemo(
    () => new THREE.MeshStandardMaterial({
      color: '#d1aa73', metalness: 0.75, roughness: 0.29, side: THREE.DoubleSide,
    }), [],
  );

  return (
    <>
      <instancedMesh ref={top} args={[geometry, material, count]} />
      <instancedMesh ref={bottom} args={[geometry, material, count]} />
    </>
  );
}

function HoleHitTargets({ board }: { board: BoardDefinition }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const count = board.columns * board.rows;
  const selected = useEditor((s) => s.selectedHole);
  const hovered = useEditor((s) => s.hoveredHole);
  const setHovered = useEditor((s) => s.setHoveredHole);
  const startWire = useEditor((s) => s.startWire);
  const activeWireId = useEditor((s) => s.activeWireId);

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i += 1) {
      const [x, , z] = holePosition(board, {
        column: i % board.columns, row: Math.floor(i / board.columns),
      });
      dummy.position.set(x, 0.05, z);
      dummy.updateMatrix();
      ref.current?.setMatrixAt(i, dummy.matrix);
    }
    if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
  }, [board, count, activeWireId]);

  const makeHole = (index: number): BoardHole => ({
    column: index % board.columns,
    row: Math.floor(index / board.columns),
  });

  return (
    <>
      {!activeWireId && <instancedMesh
        ref={ref}
        args={[undefined, undefined, count]}
        onPointerOver={(event) => {
          event.stopPropagation();
          if (event.instanceId !== undefined && !activeWireId) setHovered(makeHole(event.instanceId));
          document.body.style.cursor = activeWireId ? 'default' : 'crosshair';
        }}
        onPointerOut={() => {
          setHovered(null);
          document.body.style.cursor = '';
        }}
        onClick={(event) => {
          event.stopPropagation();
          if (event.instanceId !== undefined && !activeWireId) startWire(makeHole(event.instanceId));
        }}
      >
        <cylinderGeometry args={[board.holeRadiusMm + 0.18, board.holeRadiusMm + 0.18, 0.2, 12]} />
        <meshBasicMaterial transparent opacity={0.001} depthWrite={false} />
      </instancedMesh>}
      {selected && <HoleHalo board={board} hole={selected} color="#3475e8" />}
      {hovered && !activeWireId && <HoleHalo board={board} hole={hovered} color="#79a7e9" />}
    </>
  );
}

function HoleHalo({ board, hole, color }: {
  board: BoardDefinition; hole: BoardHole; color: string;
}) {
  const [x, , z] = holePosition(board, hole);
  return (
    <mesh position={[x, 0.17, z]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[board.padOuterRadiusMm + 0.09, board.padOuterRadiusMm + 0.34, 30]} />
      <meshBasicMaterial color={color} side={THREE.DoubleSide} depthTest={false} />
    </mesh>
  );
}

export function Board() {
  const board = useEditor((s) => s.document.board);
  return (
    <group onClick={event => {
      event.stopPropagation();
      useEditor.getState().clearSelection();
    }}>
      <BoardBody board={board} />
      <BoardPads board={board} />
      <HoleHitTargets board={board} />
    </group>
  );
}
