import { useMemo } from 'react';
import { useEditor } from '../app/store';
import { componentFrame } from '../domain/physical-placement';
import type {
  BoardDefinition, ComponentPlacement, KiCadComponent, PhysicalFootprint,
} from '../domain/document';
import { ComponentGeometry, SelectionOutline } from './PhysicalComponent';
import { PlacementGizmos } from './PlacementGizmos';
import { componentGizmoLayout } from './component-gizmo-layout';
import { useModelAssets } from './model-assets';

function PlacedModel({ component, footprint, placement, board, preview = false,
  warning = false, onComponentMenu }: {
  component: KiCadComponent;
  footprint?: PhysicalFootprint;
  placement: ComponentPlacement;
  board: BoardDefinition;
  preview?: boolean;
  warning?: boolean;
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
        if (preview) {
          const state=useEditor.getState();
          if (state.placementGesture?.source==='command') state.commitPlacementGesture();
          return;
        }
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
  const selectedComponentId = useEditor(state=>state.selectedComponentId);
  const byId = new Map((components??[]).map(c=>[c.id,c]));
  const ghost = gesture?.candidate ?? null;
  const ghostComponent = ghost ? byId.get(ghost.componentId) : undefined;
  const selectedPlacement = (placements??[]).find(p=>p.componentId===selectedComponentId);
  const selectedComponent = selectedPlacement && byId.get(selectedPlacement.componentId);
  const selectedModel=useModelAssets(state => selectedComponent
    ? state.records[selectedComponent.footprint]:undefined);
  const selectedFootprint=selectedComponent
    ? footprints?.[selectedComponent.footprint]??selectedModel?.footprint:undefined;
  const layout=useMemo(()=>selectedPlacement
    ? componentGizmoLayout(board,selectedPlacement,selectedFootprint,selectedModel)
    : null,[board,selectedPlacement,selectedFootprint,selectedModel]);
  // Keep the gizmo mounted for the entire pointer gesture, even while the
  // committed model is temporarily replaced by its translucent preview.
  const showGizmo = Boolean(selectedPlacement && selectedComponent
    && tool==='move' && (!gesture ||
       gesture.source==='move' || gesture.source==='rotate'));
  return <group>
    {(placements??[]).map(placement=>{
      const component = byId.get(placement.componentId);
      if (!component) return null;
      if (ghost?.componentId===component.id) return null;
      return <PlacedModel key={component.id} component={component}
        footprint={footprints?.[component.footprint]}
        placement={placement} board={board}
        onComponentMenu={onComponentMenu}/>;
    })}
    {showGizmo && selectedPlacement && selectedComponent && layout &&
      <PlacementGizmos key={selectedComponent.id} componentId={selectedComponent.id}
        placement={selectedPlacement} board={board}
        footprint={selectedFootprint} layout={layout}/>}
    {ghost && ghostComponent &&
      <PlacedModel key={`preview-${ghost.componentId}`}
        component={ghostComponent}
        footprint={footprints?.[ghostComponent.footprint]}
        placement={ghost} board={board} preview
        warning={Boolean(gesture?.validation?.warnings.length
          || gesture?.validation?.errors.length)}/>}
  </group>;
}
