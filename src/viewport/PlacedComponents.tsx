import { useEditor } from '../app/store';
import { holePosition } from '../domain/document';
import type { BoardDefinition, ComponentPlacement, KiCadComponent } from '../domain/document';
import * as THREE from 'three';

/** Deliberately a footprint-neutral placeholder. Actual KiCad GLBs must be
 * resolved using their footprint-local model metadata, NOT simply the symbol. */
function PlacedMarker({ component, placement, board }: {
  component: KiCadComponent; placement: ComponentPlacement; board: BoardDefinition;
}) {
  const selected = useEditor(state => state.selectedComponentId === component.id);
  const select = useEditor(state => state.selectComponent);
  const [x, , z] = holePosition(board, placement.anchorHole);
  const y = placement.side === 'top' ? 2.2 : -board.thicknessMm - 2.2;
  return (
    <group position={[x, y, z]} rotation={[0, placement.rotationQuarterTurns * Math.PI / 2, 0]}
      onClick={(event) => { event.stopPropagation(); select(component.id); }}>
      <mesh>
        <boxGeometry args={[5, 3.2, 3.8]} />
        <meshStandardMaterial color={selected ? '#387be2' : '#586b83'}
          roughness={0.55} metalness={0.12} />
      </mesh>
      <mesh position={[1.5, 1.72, 0]}>
        <boxGeometry args={[1.1, 0.15, 0.8]} />
        <meshBasicMaterial color="#efbf78" />
      </mesh>
      <mesh position={[0, 2.1, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[Math.min(7, Math.max(3.5, component.reference.length * 1.1)), 1.6]} />
        <meshBasicMaterial color={selected ? '#b8d4ff' : '#dfe5ed'} side={THREE.DoubleSide} />
      </mesh>
      {selected && <mesh>
        <boxGeometry args={[5.35, 3.55, 4.15]} />
        <meshBasicMaterial color="#ffba48" wireframe depthTest={false} />
      </mesh>}
    </group>
  );
}

export function PlacedComponents() {
  const board = useEditor(state => state.document.board);
  // A Zustand selector must return a stable snapshot for unchanged state.
  // Never use `?? []` inside the selector: it creates a fresh array on each
  // call and triggers an infinite React render loop for new assemblies.
  const components = useEditor(state => state.document.kicad?.components);
  const placements = useEditor(state => state.document.placements);
  const byId = new Map((components ?? []).map(component => [component.id, component]));
  return (
    <group>
      {(placements ?? []).map(placement => {
        const component = byId.get(placement.componentId);
        if (!component) return null;
        return <PlacedMarker key={placement.componentId}
          component={component} placement={placement} board={board} />;
      })}
    </group>
  );
}
