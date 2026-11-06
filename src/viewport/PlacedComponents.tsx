import { useEditor } from '../app/store';
import { holePosition } from '../domain/document';
import type {
  BoardDefinition, ComponentPlacement, KiCadComponent, PhysicalFootprint,
} from '../domain/document';
import { ComponentGeometry, SelectionOutline, footprintAnchor } from './PhysicalComponent';
import { useModelAssets } from './model-assets';

function PlacedModel({ component, footprint, placement, board }: {
  component: KiCadComponent;
  footprint?: PhysicalFootprint;
  placement: ComponentPlacement;
  board: BoardDefinition;
}) {
  const selected = useEditor(state => state.selectedComponentId === component.id);
  const select = useEditor(state => state.selectComponent);
  const model = useModelAssets(state => state.records[component.footprint]);
  const [x,,z] = holePosition(board, placement.anchorHole);
  const [ax, az] = footprint ? footprintAnchor(footprint) : [0,0];
  // Anchor the chosen physical pad, not an arbitrary bounding-box centre.
  const bottom = placement.side === 'bottom';
  return (
    <group position={[x, bottom ? -board.thicknessMm : 0, z]}
      rotation={[0, placement.rotationQuarterTurns * Math.PI / 2, 0]}
      onClick={event => { event.stopPropagation(); select(component.id); }}>
      <group scale={[1, bottom ? -1 : 1, 1]}>
        <group position={[-ax, 0, -az]}>
          <ComponentGeometry footprint={footprint} record={model} />
          {selected && <SelectionOutline footprint={footprint} />}
        </group>
      </group>
    </group>
  );
}

export function PlacedComponents() {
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
          placement={placement} board={board} />;
      })}
    </group>
  );
}
