import {useMemo,useRef,useState} from 'react';
import {useFrame} from '@react-three/fiber';
import {Line} from '@react-three/drei';
import * as THREE from 'three';
import type {Line2} from 'three/examples/jsm/lines/Line2.js';
import type {LineSegments2} from 'three/examples/jsm/lines/LineSegments2.js';
import type {LineMaterial} from 'three/examples/jsm/lines/LineMaterial.js';
import {useEditor} from '../app/store';
import {electricalForProject,projectNetColor} from '../domain/electrical';
import {assemblyBoards} from '../domain/document';
import type {PhysicalWire} from '../wiring/model/wire';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import type {Vec3} from '../domain/geometry';

/** Read-only overlay lines are visible through boards and never pickable.
 * Unselected connections are solid red; the selected net gets a bright orange
 * marching-dash pattern whose offset advances without rebuilding geometry. */
function AnimatedAirwire({from,to}:{from:Vec3;to:Vec3}){
  const line=useRef<Line2|LineSegments2>(null);
  useFrame(({clock})=>{
    if(line.current){
      // Drei Line uses Three's wide-line LineMaterial, which exposes dashOffset.
      const material=line.current.material as LineMaterial;
      material.dashOffset=-(clock.elapsedTime*3.5);
    }
  });
  return <Line ref={line} points={[from,to]}
    color="#ff9900" lineWidth={4}
    dashed dashSize={1.6} gapSize={1.3} dashScale={1}
    depthTest={false} depthWrite={false} renderOrder={510}
    raycast={()=>{}}
  />;
}
function Airwire({from,to,selected}:{from:Vec3;to:Vec3;selected:boolean}){
  return selected?<AnimatedAirwire from={from} to={to}/>:
    <Line points={[from,to]} color="#ed0030" lineWidth={3}
      depthTest={false} depthWrite={false} renderOrder={500}
      raycast={()=>{}}/>;
}
/** A temporary, non-pickable dual-face locator for a selected physical pin.
 * The ring and centre glow are deliberately drawn through component meshes. */
function PinBeacon({position,thicknessMm,throughHole}:{
  position:Vec3;thicknessMm:number;throughHole:boolean;
}){
  const elapsed=useRef(0);
  const group=useRef<THREE.Group>(null);
  const [finished,setFinished]=useState(false);
  useFrame((_,delta)=>{
    if(finished)return;
    elapsed.current+=delta;
    if(elapsed.current>=4){setFinished(true);return;}
    if(group.current){
      const pulse=1+Math.sin(elapsed.current*8)*.19;
      group.current.scale.setScalar(pulse);
    }
  });
  if(finished)return null;
  const positions=throughHole?[.55,-thicknessMm-.55]:
    [position[1] < -thicknessMm*.5?-thicknessMm-.55:.55];
  return <group ref={group} position={[position[0],0,position[2]]}>
    {positions.map(y=><group key={y} position={[0,y,0]}>
      <mesh rotation={[-Math.PI/2,0,0]} renderOrder={650} raycast={()=>null}>
        <torusGeometry args={[1.55,.19,8,40]}/>
        <meshBasicMaterial color="#fff32c" transparent opacity={.95}
          depthTest={false} depthWrite={false} side={THREE.DoubleSide}/>
      </mesh>
      <mesh renderOrder={651} raycast={()=>null}>
        <sphereGeometry args={[.62,16,12]}/>
        <meshBasicMaterial color="#fff8a0" transparent opacity={.9}
          depthTest={false} depthWrite={false} blending={THREE.AdditiveBlending}/>
      </mesh>
      <mesh rotation={[-Math.PI/2,0,0]} renderOrder={649} raycast={()=>null}>
        <ringGeometry args={[1.65,2.35,40]}/>
        <meshBasicMaterial color="#ffd400" transparent opacity={.22}
          depthTest={false} depthWrite={false} side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}/>
      </mesh>
    </group>)}
  </group>;
}
export function ElectricalOverlay({showAirwires,previewWires}:{
  showAirwires:boolean;
  /** Preview the electrical consequences of an uncommitted solution. */
  previewWires?:readonly PhysicalWire[];
}){
  const project=useEditor(s=>s.document);
  const selectedWireId=useEditor(s=>s.selectedWireId);
  const selectedComponentId=useEditor(s=>s.selectedComponentId);
  const selectedNetId=useEditor(s=>s.selectedNetId);
  const pinLocator=useEditor(s=>s.pinLocator);
  const previewProject=useMemo(()=>previewWires?.length
    ?{...project,wires:[...project.wires,...previewWires]}
    :project,[project,previewWires]);
  const graph=useMemo(()=>electricalForProject(previewProject),[previewProject]);
  const activeGroup=selectedWireId?graph.groups['wire:'+selectedWireId]:null;
  const boards=assemblyBoards(project);
  const roots=new Set<string>();
  if(activeGroup)roots.add(activeGroup);
  else if(selectedComponentId)for(const pin of graph.pins)
    if(pin.componentId===selectedComponentId)roots.add(graph.groups[pin.id]);
  else if(selectedNetId)for(const pin of graph.pins)
    if(pin.netId===selectedNetId)roots.add(graph.groups[pin.id]);
  const highlighted=graph.pins.filter(pin=>roots.has(graph.groups[pin.id]));
  const highlightedHoles=Object.entries(graph.groups).flatMap(([node,root])=>{
    if(!roots.has(root))return [];
    const parts=/^hole:(.+):(\d+):(\d+)$/.exec(node);
    if(!parts)return [];
    const board=boards.find(b=>b.id===parts[1]);
    if(!board)return [];
    const hole={column:Number(parts[2]),row:Number(parts[3])};
    const [x,,z]=boardHoleWorld(board,hole);
    const pin=graph.pins.find(p=>graph.groups[p.id]===root);
    return [{id:node,board,x,z,color:projectNetColor(project,pin?.netId??null)}];
  });
  return <>
    {showAirwires&&graph.airwires.map(air=><Airwire key={air.id}
      from={air.from} to={air.to} selected={air.netId===selectedNetId}/>)}
    {pinLocator&&graph.pins.filter(pin=>pin.componentId===pinLocator.componentId&&
      pin.padNumber===pinLocator.padNumber).map(pin=>{
      const board=boards.find(b=>b.id===pin.boardId);
      return board?<PinBeacon key={pinLocator.revision} position={pin.point}
        thicknessMm={board.definition.thicknessMm} throughHole={Boolean(pin.hole)}/>:null;
    })}
    {highlightedHoles.map(contact=><group key={contact.id}
      position={[contact.x,0,contact.z]} raycast={()=>null}>
      {[0.22,-contact.board.definition.thicknessMm-0.22].map(y=>
        <mesh key={y} rotation={[-Math.PI/2,0,0]} position={[0,y,0]}
          raycast={()=>null}>
          <ringGeometry args={[0.58,0.75,24]}/>
          <meshBasicMaterial color={contact.color} side={THREE.DoubleSide}
            transparent opacity={0.75} depthWrite={false}/>
        </mesh>)}
    </group>)}
    {highlighted.map(pin=>{
      const board=boards.find(b=>b.id===pin.boardId);
      const coords=board&&pin.hole?boardHoleWorld(board,pin.hole):pin.point;
      const y=pin.hole&&board?(pin.point[1]<-0.01?
        -board.definition.thicknessMm-0.2:0.2):pin.point[1]+0.2;
      return <mesh key={pin.id} position={[coords[0],y,coords[2]]}
        raycast={()=>null}>
        <sphereGeometry args={[0.46,12,8]}/>
        <meshBasicMaterial color={projectNetColor(project,pin.netId)}
          transparent opacity={0.75} depthWrite={false}/>
      </mesh>;
    })}
  </>;
}
