import {useEffect,useMemo} from 'react';
import * as THREE from 'three';
import {Board} from './Board';
import {useEditor} from '../app/store';
import {assemblyBoards,PRIMARY_BOARD_ID,type BoardEdge,type BoardInstance} from '../domain/document';
import {BOARD_EDGE_SIDES,boardPhysicalSize,boardWorldEdge} from '../domain/board-assembly';
import type {AssemblyDisplayStyle} from '../app/assembly-view-settings';

/** A real extruded puzzle-piece silhouette. Never use Drei Html or DOM
 * overlays in the scene: the marker belongs to its 3D board edge and must
 * remain behind modal dialogs. */
function puzzleOutline():THREE.Shape {
  const s=new THREE.Shape();
  s.moveTo(-1.2,-1.12);
  s.lineTo(-.44,-1.12);
  s.bezierCurveTo(-.63,-.63,.63,-.63,.44,-1.12);
  s.lineTo(1.2,-1.12);
  s.lineTo(1.2,-.34);
  s.bezierCurveTo(1.83,-.70,1.83,.70,1.2,.34);
  s.lineTo(1.2,1.12);
  s.lineTo(.40,1.12);
  s.bezierCurveTo(.65,1.73,-.65,1.73,-.40,1.12);
  s.lineTo(-1.2,1.12);
  s.closePath();
  return s;
}
const ICON_EXTRUSION={depth:.40,bevelEnabled:true,bevelThickness:.07,
  bevelSize:.05,bevelSegments:2,curveSegments:12};

function BoardEdgeHandle({position,joining,selected,dimmed,onClick}:{
  position:[number,number,number];
  joining:boolean;selected:boolean;dimmed:boolean;onClick:()=>void;
}) {
  const shape=useMemo(puzzleOutline,[]);
  useEffect(()=>()=>{document.body.style.cursor='';},[]);
  const opacity=dimmed?0.26:1;
  return <group position={position} scale={[1.5,1.5,1.5]}
    onPointerOver={event=>{event.stopPropagation();document.body.style.cursor='pointer';}}
    onPointerOut={event=>{event.stopPropagation();document.body.style.cursor='';}}
    onClick={event=>{event.stopPropagation();onClick();}}>
    <group rotation={[-Math.PI/2,0,0]}>
      {joining
        ? <mesh>
            <extrudeGeometry args={[shape,ICON_EXTRUSION]}/>
            <meshStandardMaterial color={selected?'#64b4ee':'#2782b9'}
              transparent opacity={opacity} metalness={.28} roughness={.35}/>
          </mesh>
        : <>
            {/* One joined puzzle silhouette made from two fitting shapes.
                The red diagonal strike means 'separate connection'. */}
            <mesh position={[-.68,0,0]} scale={[.68,.78,1]}>
              <extrudeGeometry args={[shape,ICON_EXTRUSION]}/>
              <meshStandardMaterial color="#d48a36" metalness={.25}
                transparent opacity={opacity} roughness={.42}/>
            </mesh>
            <mesh position={[.68,0,0]} rotation={[0,0,Math.PI]}
              scale={[.68,.78,1]}>
              <extrudeGeometry args={[shape,ICON_EXTRUSION]}/>
              <meshStandardMaterial color="#d48a36" metalness={.25}
                transparent opacity={opacity} roughness={.42}/>
            </mesh>
            <mesh position={[0,0,.61]} rotation={[0,0,-Math.PI/4]}>
              <boxGeometry args={[4.2,.32,.18]}/>
              <meshBasicMaterial color="#dc3144" depthTest={false}
                transparent opacity={opacity} toneMapped={false}/>
            </mesh>
          </>}
    </group>
    <mesh position={[0,.28,0]} visible={false}>
      <boxGeometry args={[4.2,.9,3.6]}/>
      <meshBasicMaterial transparent opacity={0}/>
    </mesh>
  </group>;
}

/** Board links are undirected for presentation. Each instance still stores
 * only one parent join, preventing accidental loops and silent board moves. */
function inSameGroup(boards:BoardInstance[],a:string,b:string):boolean {
  const seen=new Set([a]);
  let changed=true;
  while(changed){
    changed=false;
    for(const board of boards){
      if(!board.joinedTo)continue;
      const parent=board.joinedTo.boardId;
      if(seen.has(board.id)&&!seen.has(parent)){seen.add(parent);changed=true;}
      if(seen.has(parent)&&!seen.has(board.id)){seen.add(board.id);changed=true;}
    }
  }
  return seen.has(b);
}

/** Multiple true 3D substrates. Only the primary grid supports wire edits
 * until routing data can address individual board instances. */
export function BoardsScene({displayStyle}:{displayStyle:AssemblyDisplayStyle}) {
  const document=useEditor(s=>s.document);
  const selected=useEditor(s=>s.selectedBoardId);
  const boardSelectionActive=useEditor(s=>s.boardSelectionActive);
  const editSession=useEditor(s=>s.editSession);
  const selectedComponentId=useEditor(s=>s.selectedComponentId);
  const selectedComponentIds=useEditor(s=>s.selectedComponentIds);
  const selectedWireId=useEditor(s=>s.selectedWireId);
  const pending=useEditor(s=>s.pendingEdgeJoin);
  const select=useEditor(s=>s.selectBoard);
  const join=useEditor(s=>s.clickBoardEdge);
  const detach=useEditor(s=>s.detachBoard);
  const boards=assemblyBoards(document);
  return <group>
    {boards.map((instance,index)=>{
      const [width,depth]=boardPhysicalSize(instance.definition);
      const edges:Record<BoardEdge,[number,number,number]>={
        north:[0,.65,-depth/2-3.5],
        south:[0,.65,depth/2+3.5],
        east:[width/2+3.5,.65,0],
        west:[-width/2-3.5,.65,0],
      };
      const isPrimary=index===0||instance.id===PRIMARY_BOARD_ID;
      const hasJoinTarget=boards.some(other=>other.id!==instance.id&&
        !inSameGroup(boards,instance.id,other.id));
      return <group key={instance.id}
        position={[instance.positionMm[0],0,instance.positionMm[1]]}
        rotation={[0,instance.rotationQuarterTurns*Math.PI/2,0]}>
        <Board definition={instance.definition} displayStyle={displayStyle}
          interactive={isPrimary&&editSession?.kind!=='board-join'}
          onSelect={()=>select(instance.id)}/>
        {boardSelectionActive&&selected===instance.id&&<lineSegments
          position={[0,-instance.definition.thicknessMm/2,0]} raycast={()=>null}>
          <edgesGeometry args={[new THREE.BoxGeometry(width,
            instance.definition.thicknessMm+.25,depth)]}/>
          <lineBasicMaterial color="#3f87e8" depthTest={false}/>
        </lineSegments>}
        {boards.length>1 && (!editSession||editSession.kind==='board-join') &&
          (editSession?.kind==='board-join'||(boardSelectionActive&&selected===instance.id))
          && BOARD_EDGE_SIDES.map(edge=>{
          const joinedEdge=instance.joinedTo?.ownEdge===edge||
            boards.some(other=>other.joinedTo?.boardId===instance.id&&
              other.joinedTo.otherEdge===edge);
          if(joinedEdge||!hasJoinTarget)return null;
          return <BoardEdgeHandle key={edge} position={edges[edge]}
            joining
            selected={pending?.boardId===instance.id&&pending.edge===edge}
            // Dim only siblings of the selected edge on this very board.
            // Other boards stay fully legible as join targets.
            dimmed={Boolean(pending && pending.boardId===instance.id&&pending.edge!==edge)}
            onClick={()=>{
              join(instance.id,edge);
            }}/>;
        })}
      </group>;
    })}
    {/* One detach control per physical connection, located precisely over
        the shared edge. It works when EITHER connected board was clicked. */}
    {boards.filter(child=>child.joinedTo).map(child=>{
      const parent=boards.find(b=>b.id===child.joinedTo!.boardId);
      if(!parent||!child.joinedTo)return null;
      const isFocused=boardSelectionActive&&
        (!editSession||editSession.kind==='board-join')&&
        (selected===child.id||selected===parent.id);
      if(!isFocused||(selected!==child.id&&selected!==parent.id)||
        selectedComponentId||selectedComponentIds.length||selectedWireId)return null;
      const a=boardWorldEdge(parent,child.joinedTo.otherEdge);
      const b=boardWorldEdge(child,child.joinedTo.ownEdge);
      return <BoardEdgeHandle key={`detach-${child.id}`}
        position={[(a.center[0]+b.center[0])/2,3.2,
          (a.center[1]+b.center[1])/2]}
        joining={false} selected={false} dimmed={false}
        onClick={()=>detach(child.id)}/>;
    })}
  </group>;
}
