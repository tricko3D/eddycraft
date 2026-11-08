import {useEffect,useMemo} from 'react';
import * as THREE from 'three';
import {useEditor} from '../app/store';
import {electricalForProject,electricalNetColor} from '../domain/electrical';
import {assemblyBoards} from '../domain/document';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import type {Vec3} from '../domain/geometry';

/** Read-only electrical graphics. No geometry here is pickable or persisted. */
function Airwire({from,to,color}:{from:Vec3;to:Vec3;color:string}){
  const line=useMemo(()=>{
    const points=[new THREE.Vector3(from[0],from[1]+0.8,from[2]),
      new THREE.Vector3(to[0],to[1]+0.8,to[2])];
    const geometry=new THREE.BufferGeometry().setFromPoints(points);
    const material=new THREE.LineDashedMaterial({
      color,transparent:true,opacity:0.75,dashSize:0.8,gapSize:0.55,
      depthTest:true,depthWrite:false,
    });
    const object=new THREE.Line(geometry,material);
    object.computeLineDistances();
    object.raycast=()=>{};
    return object;
  },[from,to,color]);
  useEffect(()=>()=>{line.geometry.dispose();line.material.dispose();},[line]);
  return <primitive object={line} dispose={null}/>;
}
export function ElectricalOverlay({showAirwires}:{
  showAirwires:boolean;
}){
  const project=useEditor(s=>s.document);
  const selectedWireId=useEditor(s=>s.selectedWireId);
  const selectedComponentId=useEditor(s=>s.selectedComponentId);
  const graph=useMemo(()=>electricalForProject(project),[project]);
  const activeGroup=selectedWireId?graph.groups['wire:'+selectedWireId]:null;
  const boards=assemblyBoards(project);
  const roots=new Set<string>();
  if(activeGroup)roots.add(activeGroup);
  else if(selectedComponentId)for(const pin of graph.pins)
    if(pin.componentId===selectedComponentId)roots.add(graph.groups[pin.id]);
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
    return [{id:node,board,x,z,color:electricalNetColor(pin?.netId??null)}];
  });
  return <>
    {showAirwires&&graph.airwires.map(air=><Airwire key={air.id}
      from={air.from} to={air.to} color={electricalNetColor(air.netId)}/>)}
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
        <meshBasicMaterial color={electricalNetColor(pin.netId)}
          transparent opacity={0.75} depthWrite={false}/>
      </mesh>;
    })}
  </>;
}
