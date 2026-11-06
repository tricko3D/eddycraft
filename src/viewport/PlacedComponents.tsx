import { useEditor } from '../app/store';
import { componentFrame } from '../domain/physical-placement';
import type {
  BoardDefinition, ComponentPlacement, KiCadComponent, PhysicalFootprint,
} from '../domain/document';
import { ComponentGeometry, SelectionOutline } from './PhysicalComponent';
import { useModelAssets } from './model-assets';

function PlacedModel({ component, footprint, placement, board, onComponentMenu }: {
  component: KiCadComponent;
  footprint?: PhysicalFootprint;
  placement: ComponentPlacement;
  board: BoardDefinition;
  onComponentMenu?: (id: string, x: number, y: number) => void;
}) {
  const selected = useEditor(state => state.selectedComponentId === component.id);
  const select = useEditor(state => state.selectComponent);
  const model = useModelAssets(state => state.records[component.footprint]);
  // Shared transform used by snapping and 3D assembly rendering.
  const resolvedFootprint = footprint ?? model?.footprint;
  const frame = componentFrame(board, placement, resolvedFootprint);
  return (
    <group position={frame.position}
      rotation={[0, frame.rotationY, 0]}
      onClick={event => { event.stopPropagation(); select(component.id); }}
      onContextMenu={event => {
        event.stopPropagation();
        event.nativeEvent.preventDefault();
        select(component.id);
        onComponentMenu?.(component.id, event.nativeEvent.clientX, event.nativeEvent.clientY);
      }}>
      <group scale={[1, frame.normal, 1]}>
        <group position={[-frame.anchor[0], 0, -frame.anchor[1]]}>
          <ComponentGeometry footprint={resolvedFootprint} record={model} />
          {selected && <SelectionOutline footprint={resolvedFootprint} />}
        </group>
      </group>
    </group>
  );
}

export function PlacedComponents({ onComponentMenu }: {
  onComponentMenu?: (id: string, x: number, y: number) => void;
}) {
  const board = useEditor(state => state.document.board);
  const components = useEditor(state => state.document.kicad?.components);
  const footprints = useEditor(state => state.document.kicad?.footprints);
  const placements = useEditor(state => state.document.placements);
  const byId = new Map((components ?? []).map(c => [c.id,c]));
  return (
    <group>
      {(placements ?? []).map(placement => {
        const component = byId.get(placement.componentId);
        if (!component) return null;
        return <PlacedModel key={component.id} component={component}
          footprint={footprints?.[component.footprint]}
          placement={placement} board={board} onComponentMenu={onComponentMenu} />;
      })}
    </group>
  );
}
