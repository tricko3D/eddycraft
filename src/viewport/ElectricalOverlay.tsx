import {useMemo} from 'react';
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
  const highlighted=graph.pins.filter(pin=>
    (activeGroup&&graph.groups[pin.id]===activeGroup)||
    (!activeGroup&&selectedComponentId===pin.componentId));
  return <>
    {showAirwires&&graph.airwires.map(air=><Airwire key={air.id}
      from={air.from} to={air.to} color={electricalNetColor(air.netId)}/>)}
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
