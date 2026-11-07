import {GIZMO_PICK_DATA} from './viewport-picking';

/** Shared shaft, cone and invisible hit primitives for component and wire
 * manipulators. R3F events live on the caller's enclosing group; all geometry
 * here points along local +Y and is intentionally non-document state. */
export function AxisHandleVisual({
  color,opacity=1,shaftLength,shaftCenterY,shaftRadius,
  headCenterY,headRadius,headHeight,hitRadius,hitLength,hitHeadRadius,
  renderOrder=23,
}:{
  color:string;opacity?:number;
  shaftLength:number;shaftCenterY:number;shaftRadius:number;
  headCenterY:number;headRadius:number;headHeight:number;
  hitRadius:number;hitLength:number;hitHeadRadius?:number;
  renderOrder?:number;
}) {
  return <>
    <mesh position={[0,shaftCenterY,0]} renderOrder={renderOrder} raycast={()=>null}>
      <cylinderGeometry args={[shaftRadius,shaftRadius,shaftLength,14]}/>
      <meshBasicMaterial color={color} transparent={opacity<1} opacity={opacity}
        depthTest={false} depthWrite={false} toneMapped={false}/>
    </mesh>
    <mesh position={[0,headCenterY,0]} renderOrder={renderOrder+1} raycast={()=>null}>
      <coneGeometry args={[headRadius,headHeight,16]}/>
      <meshBasicMaterial color={color} transparent={opacity<1} opacity={opacity}
        depthTest={false} depthWrite={false} toneMapped={false}/>
    </mesh>
    <mesh position={[0,shaftCenterY,0]} userData={GIZMO_PICK_DATA}>
      <cylinderGeometry args={[hitRadius,hitRadius,hitLength,12]}/>
      <meshBasicMaterial transparent opacity={0} depthTest={false} depthWrite={false}/>
    </mesh>
    {hitHeadRadius!==undefined && <mesh position={[0,headCenterY,0]}
      userData={GIZMO_PICK_DATA}>
      <sphereGeometry args={[hitHeadRadius,12,10]}/>
      <meshBasicMaterial transparent opacity={0} depthTest={false} depthWrite={false}/>
    </mesh>}
  </>;
}
