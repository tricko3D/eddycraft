import { useEditor } from '../app/store';
import { componentFrame } from '../domain/physical-placement';
import type {
  BoardDefinition, ComponentPlacement, KiCadComponent, PhysicalFootprint,
} from '../domain/document';
import { ComponentGeometry, SelectionOutline } from './PhysicalComponent';
import { PlacementGizmos } from './PlacementGizmos';
import { useModelAssets } from './model-assets';

function PlacedModel({ component, footprint, placement, board, preview = false,
  warning = false, showGizmos = false, onComponentMenu }: {
  component: KiCadComponent;
  footprint?: PhysicalFootprint;
  placement: ComponentPlacement;
  board: BoardDefinition;
  preview?: boolean;
  warning?: boolean;
  showGizmos?: boolean;
  onComponentMenu?: (id: string, x: number, y: number) => void;
}) {
  const selected = useEditor(state => state.selectedComponentId === component.id);
  const select = useEditor(state => state.selectComponent);
  const model = useModelAssets(state => state.records[component.footprint]);
  const resolvedFootprint = footprint ?? model?.footprint;
  const frame = componentFrame(board,placement,resolvedFootprint);
  return <>
    <group position={frame.position} rotation={[0,frame.rotationY,0]}
      onClick={event => {
        event.stopPropagation();
        if (preview) return;
        select(component.id);
      }}
      onContextMenu={event => {
        if (preview) return;
        event.stopPropagation();
        event.nativeEvent.preventDefault();
        select(component.id);
        onComponentMenu?.(component.id,event.nativeEvent.clientX,event.nativeEvent.clientY);
      }}>
      <group scale={[1,frame.normal,1]}>
        <group position={[-frame.anchor[0],0,-frame.anchor[1]]}>
          <ComponentGeometry footprint={resolvedFootprint} record={model}
            preview={preview} warning={warning}/>
          {!preview && selected && <SelectionOutline footprint={resolvedFootprint}/>}
        </group>
      </group>
    </group>
    {!preview && selected && showGizmos &&
      <PlacementGizmos componentId={component.id} placement={placement}
        board={board} footprint={resolvedFootprint}/>}
  </>;
}

/** The committed placement stays unchanged until a gesture finishes. During
 * drag/rotation the selected instance is visually substituted by translucent
 * geometry, but document history and serialization remain untouched. */
export function PlacedComponents({ onComponentMenu }: {
  onComponentMenu?: (id: string, x: number, y: number) => void;
}) {
  const board = useEditor(state=>state.document.board);
  const components = useEditor(state=>state.document.kicad?.components);
  const footprints = useEditor(state=>state.document.kicad?.footprints);
  const placements = useEditor(state=>state.document.placements);
  const gesture = useEditor(state=>state.placementGesture);
  const tool = useEditor(state=>state.tool);
  const byId = new Map((components??[]).map(c=>[c.id,c]));
  const ghost = gesture?.candidate && gesture.overBoard ? gesture.candidate : null;
  const ghostComponent = ghost ? byId.get(ghost.componentId) : undefined;
  return <group>
    {(placements??[]).map(placement=>{
      const component = byId.get(placement.componentId);
      if (!component) return null;
      if (ghost?.componentId===component.id) return null;
      return <PlacedModel key={component.id} component={component}
        footprint={footprints?.[component.footprint]}
        placement={placement} board={board}
        showGizmos={tool==='select' && !gesture}
        onComponentMenu={onComponentMenu}/>;
    })}
    {ghost && ghostComponent &&
      <PlacedModel key={`preview-${ghost.componentId}`}
        component={ghostComponent}
        footprint={footprints?.[ghostComponent.footprint]}
        placement={ghost} board={board} preview
        warning={Boolean(gesture?.validation?.warnings.length
          || gesture?.validation?.errors.length)}/>}
  </group>;
}
