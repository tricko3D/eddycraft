import {trimmedComponentRecord} from './model-pin-trimming';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditor, type ActiveTool } from '../app/store';
import { componentAcceptsPointer } from './component-interaction';
import { componentFrame } from '../domain/physical-placement';
import {assemblyBoards} from '../domain/document';
import type {
  BoardDefinition, ComponentPlacement, KiCadComponent, PhysicalFootprint,
} from '../domain/document';
import { ComponentGeometry, ComponentCollisionGlow } from './PhysicalComponent';
import {collidingComponentIds} from '../domain/component-collisions';
import { ComponentSolderJoints } from './ComponentSolder';
import {solderedBoardSites} from '../domain/solder';
import type { AssemblyDisplayStyle } from '../app/assembly-view-settings';
import { BacksideFootprint } from './BacksideFootprint';
import { PlacementGizmos } from './PlacementGizmos';
import { componentGizmoLayout } from './component-gizmo-layout';
import {worldGizmoLayout,groupGizmoLayout} from './gizmos/world-frame';
import {canMoveSelection} from '../editor/selection-policy';
import { useModelAssets,prioritizeFootprint } from './model-assets';
import {beginLoading,type LoadingSession} from '../app/loading-tasks';
import {useCadPick} from '../cad-interaction/pick-context';

function PlacedModel({ component, footprint, placement, board, solderedSites, tool,
  preview = false, warning = false, buildWarning = false, collisionPhase,
  showComponentGeometry = true, showSolder = true,
  showFootprintComponentSide = false, showFootprintSolderSide = true,
  displayStyle = 'shaded', onComponentMenu, readOnly=false }: {
  component: KiCadComponent;
  footprint?: PhysicalFootprint;
  placement: ComponentPlacement;
  board: BoardDefinition;
  solderedSites:ReadonlySet<string>;
  tool: ActiveTool;
  showComponentGeometry?:boolean;
  showSolder?:boolean;
  showFootprintComponentSide?:boolean;
  showFootprintSolderSide?:boolean;
  displayStyle?:AssemblyDisplayStyle;
  preview?: boolean;
  warning?: boolean;
  buildWarning?: boolean;
  collisionPhase?:number;
  readOnly?:boolean;
  onComponentMenu?: (id: string, x: number, y: number) => void;
}) {
  const selected = useEditor(state =>
    !readOnly&&(state.selectedComponentId===component.id||
    state.selectedComponentIds.includes(component.id)));
  const moveOwner=useEditor(state=>state.tool==='move'?state.selectedComponentId:null);
  const boardJoining=useEditor(state=>state.editSession?.kind==='board-join');
  const wireEditing=useEditor(state=>state.editSession?.kind==='wire');
  const [hovered,setHovered]=useState(false);
  const pick=useCadPick();
  // The selected part exclusively owns the movement tool until Space.
  // Non-selected models must not steal the move gizmo through 3D raycasts.
  const interactive=!readOnly && !boardJoining && !wireEditing && componentAcceptsPointer(tool,preview);
  const blockedByMove=Boolean(moveOwner&&moveOwner!==component.id);
  useEffect(()=>{
    if (interactive) return;
    setHovered(false);
    // Clear a stale grab cursor if Wire was activated while the component
    // was hovered. The Wire tool owns its own crosshair cursor.
    if (document.body.style.cursor==='grab') document.body.style.cursor='';
  },[interactive]);
  const model = useModelAssets(state => state.records[component.footprint]);
  const resolvedFootprint = footprint ?? model?.footprint;
  const assembledModel=trimmedComponentRecord(model,resolvedFootprint,board,placement);
  const frame = componentFrame(board,placement,resolvedFootprint);
  const selectPart=(additive:boolean,event?:MouseEvent)=>{
    if(event&&pick){
      pick({kind:'component',id:component.id},event,additive);
      return;
    }
    const state=useEditor.getState();
    if(blockedByMove&&!additive)return;
    if(additive)state.toggleComponentSelection(component.id);
    else state.selectComponent(component.id);
  };
  const showComponentMenu=(x:number,y:number)=>{
    const state=useEditor.getState();
    if(blockedByMove)return;
    if(!(state.selectedComponentIds.length>1&&
      state.selectedComponentIds.includes(component.id)))
      state.selectComponent(component.id);
    onComponentMenu?.(component.id,x,y);
  };
  return <>
    {showComponentGeometry && <group position={frame.position} rotation={[0,frame.rotationY,0]}
      userData={interactive?{cadPick:{kind:'component',id:component.id}}:
        !readOnly&&wireEditing?{cadOccluder:true}:{}}
      // In Wire mode the actual rendered component can occlude conductors.
      // It cannot be selected, but its nearest surface stops hidden wire hits.
      onPointerMove={!readOnly&&wireEditing?event=>event.stopPropagation():undefined}
      onPointerOver={interactive ? event=>{
        event.stopPropagation();
        // The body is selectable, but it is not a drag handle. The real
        // gizmo owns the grab/finger cursor and hover emphasis.
        if(!selected&&!blockedByMove)setHovered(true);
      } : undefined}
      onPointerOut={interactive ? event=>{
        event.stopPropagation();
        setHovered(false);
      } : undefined}
      onClick={interactive ? event => {
        event.stopPropagation();
        selectPart(event.nativeEvent.ctrlKey||event.nativeEvent.metaKey,event.nativeEvent);
      } : undefined}
      onContextMenu={interactive ? event => {
        event.stopPropagation();
        event.nativeEvent.preventDefault();
        showComponentMenu(event.nativeEvent.clientX,event.nativeEvent.clientY);
      } : undefined}>
      <group scale={[1,frame.normal,1]}>
        <group position={[-frame.anchor[0],0,-frame.anchor[1]]}>
          {/* A moving placement remains an opaque, selected component.
              The preview flag still disables picking and committed solder,
              but must not turn the GLB into a translucent ghost. */}
          <ComponentGeometry footprint={resolvedFootprint} record={assembledModel}
            preview={false} warning={warning} buildWarning={buildWarning}
            highlight={!preview && hovered && !selected}
            selected={selected||preview} displayStyle={displayStyle}/>
          {collisionPhase!==undefined &&
            <ComponentCollisionGlow footprint={resolvedFootprint}
              record={assembledModel} phase={collisionPhase}/>}
        </group>
      </group>
    </group>}
    {(showFootprintComponentSide || showFootprintSolderSide) && resolvedFootprint &&
      <BacksideFootprint board={board} placement={placement} component={component}
        footprint={resolvedFootprint} preview={false}
        showComponentSide={showFootprintComponentSide}
        showSolderSide={showFootprintSolderSide} selected={selected||preview}
        onSelect={interactive?selectPart:undefined}
        onContextMenu={interactive?showComponentMenu:undefined}/>}
    {showComponentGeometry && !preview && resolvedFootprint &&
      <ComponentSolderJoints board={board} placement={placement}
        footprint={resolvedFootprint} solderedSites={solderedSites}
        displayStyle={displayStyle} showSolder={showSolder}/>}
  </>;
}

/** The committed placement stays unchanged until a gesture finishes. During
 * drag/rotation the selected instance moves as an opaque highlighted preview.
 * Document history and serialization remain untouched. */
export function PlacedComponents({ onComponentMenu, showComponents = true,showSolder=true,
  showFootprintComponentSide = false, showFootprintSolderSide = true,
  displayStyle = 'shaded', installedIds, unconfirmedIds, buildPart }: {
  onComponentMenu?: (id: string, x: number, y: number) => void;
  showComponents?:boolean;
  showSolder?:boolean;
  showFootprintComponentSide?:boolean;
  showFootprintSolderSide?:boolean;
  displayStyle?: AssemblyDisplayStyle;
  installedIds?:ReadonlySet<string>;
  unconfirmedIds?:ReadonlySet<string>;
  buildPart?: {id:string; offsetMm:number};
}) {
  const project=useEditor(state=>state.document);
  const modelRecords=useModelAssets(state=>state.records);
  const boardInstances=assemblyBoards(project);
  const primaryId=boardInstances[0].id;
  const solderedByBoard=useMemo(()=>{
    const sites=new Map<string,Set<string>>();
    if(installedIds)return sites;
    for(const wire of project.wires)for(const {board,hole} of solderedBoardSites(project,wire)){
      const keys=sites.get(board.id)??new Set<string>();
      keys.add(hole.column+':'+hole.row);
      sites.set(board.id,keys);
    }
    return sites;
  },[project,installedIds]);
  const components = useEditor(state=>state.document.kicad?.components);
  const footprints = useEditor(state=>state.document.kicad?.footprints);
  const savedPlacements = useEditor(state=>state.document.placements);
  const placements = useMemo(()=>installedIds?savedPlacements?.filter(p=>installedIds.has(p.componentId)||p.componentId===buildPart?.id):savedPlacements,
    [installedIds,savedPlacements,buildPart?.id]);
  const gesture = useEditor(state=>installedIds?null:state.placementGesture);
  const placementLoad=useRef<LoadingSession|null>(null);
  useEffect(()=>{
    if(!showComponents||!components?.length){
      placementLoad.current?.finish();
      placementLoad.current=null;
      return;
    }
    const refs=new Set((placements??[]).map(p=>
      components.find(c=>c.id===p.componentId)?.footprint).filter(
        (name):name is string=>Boolean(name)));
    if(!refs.size){
      placementLoad.current?.finish();
      placementLoad.current=null;
      return;
    }
    const total=refs.size;
    let finished=0;
    for(const name of refs){
      const status=modelRecords[name]?.status;
      if(status&&status!=='preparing')finished++;
      else prioritizeFootprint(name);
    }
    if(finished>=total){
      placementLoad.current?.finish();
      placementLoad.current=null;
      return;
    }
    if(!placementLoad.current)
      placementLoad.current=beginLoading('Loading placed component geometry',
        {total,priority:4});
    placementLoad.current.progress(finished,total);
  },[components,placements,modelRecords,showComponents]);
  useEffect(()=>()=>{placementLoad.current?.finish();placementLoad.current=null;},[]);
  const tool = useEditor(state=>state.tool);
  const selectedComponentId = useEditor(state=>state.selectedComponentId);
  const selectedComponentIds=useEditor(state=>state.selectedComponentIds);
  const byId = new Map((components??[]).map(c=>[c.id,c]));
  const ghosts=gesture?.groupCandidates??(gesture?.candidate?[gesture.candidate]:[]);
  const ghostIds=new Set(ghosts.map(p=>p.componentId));
  const collisionPhases=useMemo(()=>{
    if(installedIds)return new Map<string,number>();
    // Evaluate the current pointer candidate and committed placements in one
    // document; both members begin pulsing as soon as their outlines collide.
    const collisionDocument=ghosts.length
      ? {...project,placements:[...(placements??[]).filter(p=>!ghostIds.has(p.componentId)),
          ...ghosts]}
      : project;
    const ids=collidingComponentIds(collisionDocument,modelRecords);
    return new Map(ids.map((id,index)=>[id,index*2.399963229728653] as const));
  },[project,placements,gesture,modelRecords,installedIds]);
  const selectionMovable=canMoveSelection(selectedComponentIds,placements??[]);
  const groupPlacements=(placements??[]).filter(p=>
    selectedComponentIds.includes(p.componentId));
  const groupMode=selectedComponentIds.length>1;
  const selectedPlacement=groupMode?groupPlacements[0]:
    (placements??[]).find(p=>p.componentId===selectedComponentId);
  const selectedComponent = selectedPlacement && byId.get(selectedPlacement.componentId);
  const selectedModel=useModelAssets(state => selectedComponent
    ? state.records[selectedComponent.footprint]:undefined);
  const selectedFootprint=selectedComponent
    ? footprints?.[selectedComponent.footprint]??selectedModel?.footprint:undefined;
  const gizmoPlacement=groupMode
    ?(gesture?.groupCandidates?.[0]??selectedPlacement)
    :gesture?.candidate?.componentId===selectedComponentId
      ?gesture.candidate:selectedPlacement;
  const owner=boardInstances.find(item=>
    item.id===(gizmoPlacement?.boardId??primaryId))??boardInstances[0];
  const layout=useMemo(()=>{
    if(!gizmoPlacement)return null;
    if(!groupMode)return worldGizmoLayout(owner,
      componentGizmoLayout(owner.definition,
        gizmoPlacement,selectedFootprint,selectedModel));
    const members=gesture?.groupCandidates??groupPlacements;
    return groupGizmoLayout(members.map(p=>{
      const item=boardInstances.find(b=>b.id===(p.boardId??primaryId))??boardInstances[0];
      const comp=byId.get(p.componentId);
      const fp=comp?footprints?.[comp.footprint]??modelRecords[comp.footprint]?.footprint:undefined;
      return worldGizmoLayout(item,componentGizmoLayout(item.definition,p,fp,
        comp?modelRecords[comp.footprint]:undefined));
    }));
  },[groupMode,owner,gizmoPlacement,selectedFootprint,selectedModel,
    gesture,groupPlacements,boardInstances,modelRecords,footprints]);
  // Keep the gizmo mounted for the entire pointer gesture, even while the
  // committed model is temporarily replaced by its opaque highlighted preview.
  const showGizmo = !installedIds&&Boolean((showComponents || showFootprintComponentSide ||
    showFootprintSolderSide) && selectedPlacement && selectedComponent
    && selectionMovable
    && tool==='move' && (!gesture ||
       gesture.source==='move' || gesture.source==='rotate'));
  return <group>
    {(placements??[]).map(placement=>{
      const component = byId.get(placement.componentId);
      if (!component) return null;
      if (ghostIds.has(component.id)) return null;

      const instance=boardInstances.find(item=>item.id===(placement.boardId??primaryId))??
        boardInstances[0];
      return <group key={component.id}
        position={[instance.positionMm[0],buildPart?.id===component.id
          ? buildPart.offsetMm*(placement.side==='top'?1:-1) : 0,instance.positionMm[1]]}
        rotation={[0,instance.rotationQuarterTurns*Math.PI/2,0]}>
        <PlacedModel component={component}
          footprint={footprints?.[component.footprint]}
          placement={placement} board={instance.definition}
          solderedSites={solderedByBoard.get(instance.id)??new Set<string>()} tool={tool}
          showComponentGeometry={showComponents} showSolder={!installedIds&&showSolder} readOnly={Boolean(installedIds)}
          showFootprintComponentSide={showFootprintComponentSide && buildPart?.id!==component.id}
          showFootprintSolderSide={showFootprintSolderSide && buildPart?.id!==component.id}
          displayStyle={displayStyle}
          buildWarning={unconfirmedIds?.has(component.id)}
          collisionPhase={collisionPhases.get(component.id)}
          onComponentMenu={onComponentMenu}/>
      </group>;
    })}
    {showGizmo && gizmoPlacement && selectedComponent && layout &&
      <PlacementGizmos key={selectedComponent.id} componentId={selectedComponent.id}
        placement={gizmoPlacement} board={owner.definition}
        boardInstance={owner} footprint={selectedFootprint} layout={layout}
        groupMode={groupMode}/>}
    {ghosts.map(ghost=>{
      const ghostComponent=byId.get(ghost.componentId);
      if(!ghostComponent)return null;
      const instance=boardInstances.find(b=>b.id===(ghost.boardId??primaryId))??
        boardInstances[0];
      return <group key={`preview-${ghost.componentId}`}
        position={[instance.positionMm[0],0,instance.positionMm[1]]}
        rotation={[0,instance.rotationQuarterTurns*Math.PI/2,0]}>
        <PlacedModel component={ghostComponent}
          footprint={footprints?.[ghostComponent.footprint]}
          placement={ghost} board={instance.definition}
          solderedSites={solderedByBoard.get(instance.id)??new Set<string>()} tool={tool} preview
          showComponentGeometry={showComponents} showSolder={showSolder}
          showFootprintComponentSide={showFootprintComponentSide}
          showFootprintSolderSide={showFootprintSolderSide}
          displayStyle={displayStyle}
          collisionPhase={collisionPhases.get(ghost.componentId)}
          warning={Boolean(gesture?.validation?.warnings.length
            || gesture?.validation?.errors.length)}/>
      </group>;
    })}
  </group>;
}

