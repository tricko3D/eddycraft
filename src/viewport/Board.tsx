import { useLayoutEffect, useMemo, useRef } from 'react';
import type {ThreeEvent} from '@react-three/fiber';
import * as THREE from 'three';
import { useEditor } from '../app/store';
import { holePosition, type BoardDefinition, type BoardHole } from '../domain/document';
import type { AssemblyDisplayStyle } from '../app/assembly-view-settings';
import { FEATURE_EDGE_MATERIAL, featureEdgesFor } from './display-material';
import {COPPER_METALNESS,COPPER_ROUGHNESS,COPPER_PAD_COLOR} from './copper-material';
import {boardPhysicalSize,boardMountingHoles,boardSolderFingers,MOUNTING_HOLE_RADIUS_MM} from '../domain/board-assembly';
import {padPickY,padHaloY,type PadFace} from './board-pad-picking';
import {useCadPick} from '../cad-interaction/pick-context';

const TOP_PAD_Y = 0.045;

// A board restored by Undo uses the same immutable BoardDefinition object.
// Reuse its expensive triangulated substrate (hundreds of drilled holes)
// rather than blocking the viewport while ExtrudeGeometry builds it again.
// R3F must not dispose these shared geometries on board unmount.
const substrateCache=new WeakMap<BoardDefinition,THREE.ExtrudeGeometry>();
const simplifiedSubstrateCache=new WeakMap<BoardDefinition,THREE.ExtrudeGeometry>();
const substrateOutlineCache=new WeakMap<THREE.ExtrudeGeometry,THREE.BufferGeometry>();

function BoardBody({ board, displayStyle, editable, onSelect, showHoles }: {
  board: BoardDefinition;
  displayStyle: AssemblyDisplayStyle;
  editable:boolean;
  onSelect:()=>void;
  showHoles:boolean;
}) {
  const geometry = useMemo(() => {
    const cache=showHoles?substrateCache:simplifiedSubstrateCache;
    const cached=cache.get(board);
    if(cached)return cached;
    const [width,depth]=boardPhysicalSize(board);
    const shape=new THREE.Shape();
    shape.moveTo(-width/2,-depth/2);
    shape.lineTo(width/2,-depth/2);
    shape.lineTo(width/2,depth/2);
    shape.lineTo(-width/2,depth/2);
    shape.closePath();
    // Fixing holes are round physical bores. Edge fingers are SOLID surface
    // contacts and must never be subtracted from the extruded substrate.
    for(const [x,z] of boardMountingHoles(board)){
      const hole=new THREE.Path();
      hole.absarc(x,z,MOUNTING_HOLE_RADIUS_MM,0,Math.PI*2,true);
      shape.holes.push(hole);
    }
    if(showHoles)for (let row = 0; row < board.rows; row += 1) {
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
    cache.set(board,result);
    return result;
  }, [board,showHoles]);

  const outline=useMemo(()=>{
    if(displayStyle!=='transparent-edges')return null;
    const cached=substrateOutlineCache.get(geometry);
    if(cached)return cached;
    const edges=featureEdgesFor(geometry);
    substrateOutlineCache.set(geometry,edges);
    return edges;
  },[geometry,displayStyle]);
  return <group>
    <mesh geometry={geometry} receiveShadow dispose={null}
      userData={editable?{cadOccluder:true}:{}}
      raycast={editable?undefined:()=>null}
      onClick={editable?event=>{event.stopPropagation();onSelect();}:undefined}>
      {displayStyle==='shaded' &&
        <meshStandardMaterial color="#176b53" roughness={0.78}
          metalness={0.04} side={THREE.DoubleSide}/>}
      {displayStyle==='unshaded' &&
        <meshBasicMaterial color="#176b53" side={THREE.DoubleSide}/>}
      {displayStyle==='wireframe' &&
        <meshBasicMaterial color="#43687a" wireframe side={THREE.DoubleSide}/>}
      {displayStyle==='transparent-edges' &&
        <meshBasicMaterial color="#2f9a7d" transparent opacity={0.16}
          depthWrite={false} side={THREE.DoubleSide}/>}
    </mesh>
    {outline && <lineSegments geometry={outline} material={FEATURE_EDGE_MATERIAL}
      raycast={()=>null} dispose={null}/>}
  </group>;
}

/** Declarative materials let R3F replace only the material attachment.
 * Each pad mesh owns its own ring geometry, avoiding accidental disposal
 * of a buffer still used by the other face when the mode changes. */
function BoardPadMaterial({displayStyle}:{displayStyle:AssemblyDisplayStyle}) {
  if(displayStyle==='shaded') return <meshStandardMaterial
    color={COPPER_PAD_COLOR} metalness={COPPER_METALNESS} roughness={COPPER_ROUGHNESS}
    side={THREE.DoubleSide}/>;
  return <meshBasicMaterial
    color={displayStyle==='wireframe'?'#ad9874':COPPER_PAD_COLOR}
    wireframe={displayStyle==='wireframe'}
    transparent={displayStyle==='transparent-edges'}
    opacity={displayStyle==='transparent-edges'?0.32:1}
    depthWrite={displayStyle!=='transparent-edges'}
    side={THREE.DoubleSide}/>;
}

function BoardPads({ board, displayStyle }: {
  board: BoardDefinition;
  displayStyle: AssemblyDisplayStyle;
}) {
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

  // Keep both instanced meshes alive across all style changes. Passing
  // material in the instancedMesh constructor args reconstructed the meshes
  // on every style toggle, and R3F disposed the shared RingGeometry. On
  // returning to Shaded the pad material was pointing at a dead GPU buffer
  // until switching tabs forced a new board mount.
  return (
    <>
      <instancedMesh ref={top} args={[undefined,undefined,count]} raycast={()=>null}>
        <ringGeometry args={[board.holeRadiusMm,board.padOuterRadiusMm,24]}/>
        <BoardPadMaterial displayStyle={displayStyle}/>
      </instancedMesh>
      <instancedMesh ref={bottom} args={[undefined,undefined,count]} raycast={()=>null}>
        <ringGeometry args={[board.holeRadiusMm,board.padOuterRadiusMm,24]}/>
        <BoardPadMaterial displayStyle={displayStyle}/>
      </instancedMesh>
    </>
  );
}

/** Rounded rectangular copper finger geometry, unlike a circular pad. */
function fingerShape():THREE.Shape {
  const shape=new THREE.Shape();
  const r=.36;
  shape.moveTo(-1+r,-1);
  shape.lineTo(1-r,-1);
  shape.quadraticCurveTo(1,-1,1,-1+r);
  shape.lineTo(1,1-r);
  shape.quadraticCurveTo(1,1,1-r,1);
  shape.lineTo(-1+r,1);
  shape.quadraticCurveTo(-1,1,-1,1-r);
  shape.lineTo(-1,-1+r);
  shape.quadraticCurveTo(-1,-1,-1+r,-1);
  shape.closePath();
  return shape;
}

/** Actual solid copper fingers on the board surface, not holes.
 * Geometry is shared across all instances and uses each board's margins. */
function EdgeRailCopper({board,displayStyle}:{board:BoardDefinition;displayStyle:AssemblyDisplayStyle}) {
  const fingers=useMemo(()=>boardSolderFingers(board),[board]);
  const contactShape=useMemo(fingerShape,[]);
  const count=fingers.length;
  const top=useRef<THREE.InstancedMesh>(null);
  const bottom=useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(()=>{
    const dummy=new THREE.Object3D();
    fingers.forEach((finger,i)=>{
      dummy.position.set(finger.x,TOP_PAD_Y,finger.z);
      dummy.rotation.set(-Math.PI/2,0,0);
      dummy.scale.set(finger.rx,finger.rz,1);
      dummy.updateMatrix();
      top.current?.setMatrixAt(i,dummy.matrix);
      dummy.position.y=-board.thicknessMm-TOP_PAD_Y;
      dummy.updateMatrix();
      bottom.current?.setMatrixAt(i,dummy.matrix);
    });
    if(top.current)top.current.instanceMatrix.needsUpdate=true;
    if(bottom.current)bottom.current.instanceMatrix.needsUpdate=true;
  },[fingers,board.thicknessMm]);
  if(!count)return null;
  const color=displayStyle==='transparent-edges'?'#d4e3e7':'#c7cfd5';
  return <group>
    {[top,bottom].map((mesh,index)=><instancedMesh key={index} ref={mesh}
      args={[undefined,undefined,count]} raycast={()=>null}>
      <shapeGeometry args={[contactShape]}/>
      <meshStandardMaterial color={color} metalness={0.82} roughness={0.26}
        side={THREE.DoubleSide} wireframe={displayStyle==='wireframe'}
        transparent={displayStyle==='transparent-edges'}
        opacity={displayStyle==='transparent-edges'?0.36:1}/>
    </instancedMesh>)}
  </group>;
}

function MountingHoleRims({board,displayStyle}:{board:BoardDefinition;displayStyle:AssemblyDisplayStyle}) {
  const holes=useMemo(()=>boardMountingHoles(board),[board]);
  if(!holes.length)return null;
  return <group>
    {holes.flatMap(([x,z],index)=>[0,1].map(side=>
      <mesh key={index+'-'+side} position={[x,side? -board.thicknessMm-TOP_PAD_Y:TOP_PAD_Y,z]}
        rotation={[-Math.PI/2,0,0]} raycast={()=>null}>
        <ringGeometry args={[MOUNTING_HOLE_RADIUS_MM+.02,MOUNTING_HOLE_RADIUS_MM+.34,24]}/>
        <meshStandardMaterial color="#9daaaa" metalness={0.45} roughness={0.53}
          wireframe={displayStyle==='wireframe'} side={THREE.DoubleSide}/>
      </mesh>))}
  </group>;
}

/** A simplified, non-interactive hole grid. It shares the physical hole
 * coordinates but removes expensive substrate perforations and copper rings.
 * The independent invisible hole pick meshes remain fully interactive. */
function HoleDots({board}:{board:BoardDefinition}) {
  const top=useRef<THREE.InstancedMesh>(null);
  const bottom=useRef<THREE.InstancedMesh>(null);
  const count=board.columns*board.rows;
  useLayoutEffect(()=>{
    const marker=new THREE.Object3D();
    marker.rotation.set(-Math.PI/2,0,0);
    for(let i=0;i<count;i++){
      const [x,,z]=holePosition(board,{column:i%board.columns,
        row:Math.floor(i/board.columns)});
      marker.position.set(x,0.012,z);
      marker.updateMatrix();
      top.current?.setMatrixAt(i,marker.matrix);
      marker.position.y=-board.thicknessMm-0.012;
      marker.rotation.set(Math.PI/2,0,0);
      marker.updateMatrix();
      bottom.current?.setMatrixAt(i,marker.matrix);
      marker.rotation.set(-Math.PI/2,0,0);
    }
    if(top.current)top.current.instanceMatrix.needsUpdate=true;
    if(bottom.current)bottom.current.instanceMatrix.needsUpdate=true;
  },[board,count]);
  return <>
    <instancedMesh ref={top} args={[undefined,undefined,count]} raycast={()=>null}>
      <circleGeometry args={[Math.max(.16,board.holeRadiusMm*.4),12]}/>
      <meshBasicMaterial color="#0b1813" side={THREE.DoubleSide}
        depthTest depthWrite={false} toneMapped={false}/>
    </instancedMesh>
    <instancedMesh ref={bottom} args={[undefined,undefined,count]} raycast={()=>null}>
      <circleGeometry args={[Math.max(.16,board.holeRadiusMm*.4),12]}/>
      <meshBasicMaterial color="#0b1813" side={THREE.DoubleSide}
        depthTest depthWrite={false} toneMapped={false}/>
    </instancedMesh>
  </>;
}
function HoleHitTargets({ board, boardId }: { board: BoardDefinition; boardId:string }) {
  const top=useRef<THREE.InstancedMesh>(null);
  const bottom=useRef<THREE.InstancedMesh>(null);
  const count=board.columns*board.rows;
  const selected=useEditor(s=>s.selectedHole);
  const hovered=useEditor(s=>s.hoveredHole);
  const setHovered=useEditor(s=>s.setHoveredHole);
  const primaryId=useEditor(s=>s.document.boardInstances?.[0]?.id??'board-primary');
  const owns=(hole:BoardHole|null)=>Boolean(hole&&(hole.boardId??primaryId)===boardId);
  const startWire=useEditor(s=>s.startWire);
  const pick=useCadPick();
  const moving=useEditor(s=>s.tool==='move'&&Boolean(s.selectedComponentId));

  useLayoutEffect(()=>{
    const dummy=new THREE.Object3D();
    for(let i=0;i<count;i++){
      const [x,,z]=holePosition(board,{
        column:i%board.columns,row:Math.floor(i/board.columns),
      });
      dummy.position.set(x,padPickY(board,'top'),z);
      dummy.updateMatrix();
      top.current?.setMatrixAt(i,dummy.matrix);
      dummy.position.y=padPickY(board,'bottom');
      dummy.updateMatrix();
      bottom.current?.setMatrixAt(i,dummy.matrix);
    }
    if(top.current)top.current.instanceMatrix.needsUpdate=true;
    if(bottom.current)bottom.current.instanceMatrix.needsUpdate=true;
  },[board,count]);

  const makeHole=(index:number,side:PadFace):BoardHole=>({
    column:index%board.columns,
    row:Math.floor(index/board.columns),
    ...(boardId===primaryId?{}:{boardId}),
    side,
  });

  const onHover=(side:PadFace)=>(event:ThreeEvent<PointerEvent>)=>{
    event.stopPropagation();
    // Both copper faces are selectable. R3F sorts the two independent
    // mesh hits by actual camera-ray distance: the near face wins.
    if(event.instanceId!==undefined)
      setHovered(makeHole(event.instanceId,side));
    document.body.style.cursor='crosshair';
  };
  const onClick=(side:PadFace)=>(event:ThreeEvent<MouseEvent>)=>{
    event.stopPropagation();
    if(event.instanceId!==undefined){
      const hole=makeHole(event.instanceId,side);
      if(pick)pick({kind:'hole',hole},event.nativeEvent);
      else startWire(hole);
    }
  };

  return <>
    <>
      {/* Hidden meshes still raycast; the targets cost no draw call. */}
      <instancedMesh ref={top} args={[undefined,undefined,count]} visible={false}
        userData={{cadPick:{kind:'hole',boardId,columns:board.columns,face:'top'}}}
        onPointerOver={onHover('top')}
        onPointerOut={()=>{setHovered(null);document.body.style.cursor='';}}
        onClick={onClick('top')}>
        <cylinderGeometry args={[board.holeRadiusMm+.18,
          board.holeRadiusMm+.18,.2,12]}/>
        <meshBasicMaterial transparent opacity={.001} depthWrite={false}/>
      </instancedMesh>
      <instancedMesh ref={bottom} args={[undefined,undefined,count]} visible={false}
        userData={{cadPick:{kind:'hole',boardId,columns:board.columns,face:'bottom'}}}
        onPointerOver={onHover('bottom')}
        onPointerOut={()=>{setHovered(null);document.body.style.cursor='';}}
        onClick={onClick('bottom')}>
        <cylinderGeometry args={[board.holeRadiusMm+.18,
          board.holeRadiusMm+.18,.2,12]}/>
        <meshBasicMaterial transparent opacity={.001} depthWrite={false}/>
      </instancedMesh>
    </>
    {!moving&&owns(selected)&&<HoleHalo board={board} hole={selected!}
      color="#3475e8"/>}
    {!moving&&owns(hovered)&&<HoleHalo board={board}
      hole={hovered!} color="#79a7e9"/>}
  </>;
}

function HoleHalo({board,hole,color}:{
  board:BoardDefinition;hole:BoardHole;color:string;
}) {
  const [x,,z]=holePosition(board,hole);
  return (
    <mesh position={[x,padHaloY(board,hole.side??'top'),z]}
      rotation={[-Math.PI/2,0,0]} raycast={()=>null}>
      <ringGeometry args={[board.padOuterRadiusMm+.09,
        board.padOuterRadiusMm+.34,30]}/>
      <meshBasicMaterial color={color} side={THREE.DoubleSide}
        depthTest depthWrite={false}/>
    </mesh>
  );
}

export function Board({displayStyle='shaded',definition,showCopper=true,showHoles=true,interactive=true,readOnly=false,boardId='board-primary'}:{
  displayStyle?:AssemblyDisplayStyle;
  showCopper?:boolean;
  showHoles?:boolean;
  definition?:BoardDefinition;
  interactive?:boolean;
  readOnly?:boolean;
  boardId?:string;
}) {
  const defaultBoard = useEditor((s) => s.document.board);
  const board = definition??defaultBoard;
  const boardEditing=useEditor(s=>s.editSession?.kind==='board-join');
  const selectBoard=useEditor(s=>s.selectBoard);
  return (
    <group>
      <BoardBody board={board} displayStyle={displayStyle}
        showHoles={showHoles} editable={!readOnly&&boardEditing} onSelect={()=>selectBoard(boardId)}/>
      {!showHoles&&<HoleDots board={board}/>}
      {showCopper && showHoles && <>
        <BoardPads board={board} displayStyle={displayStyle}/>
        <EdgeRailCopper board={board} displayStyle={displayStyle}/>
        <MountingHoleRims board={board} displayStyle={displayStyle}/>
      </>}
      {interactive && <HoleHitTargets board={board} boardId={boardId} />}
    </group>
  );
}
