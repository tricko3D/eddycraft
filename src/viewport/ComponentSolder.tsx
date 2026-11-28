import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import type { BoardDefinition, ComponentPlacement, PhysicalFootprint } from '../domain/document';
import { componentLeadAttachments } from '../domain/component-leads';
import { componentSolderInstances } from './component-solder-instances';
import type { AssemblyDisplayStyle } from '../app/assembly-view-settings';

const SOLDER_COLOR = '#CBCFD6';
const LEAD_COLOR = '#C0C8D2';
function SolderSurface({color,displayStyle}:{
  color:string;displayStyle:AssemblyDisplayStyle;
}) {
  if(displayStyle==='shaded')
    return <meshStandardMaterial color={color} metalness={0.78} roughness={0.29}/>;
  if(displayStyle==='unshaded')
    return <meshBasicMaterial color={color}/>;
  if(displayStyle==='wireframe')
    return <meshBasicMaterial color={color} wireframe/>;
  return <meshBasicMaterial color={color} transparent opacity={0.3}
    depthWrite={false} side={THREE.DoubleSide}/>;
}


/** One instanced mesh per part type keeps a component at two draw calls,
 * instead of one per lead segment and fillet. */
function InstancedSolderParts({matrices,color,displayStyle,children}:{
  matrices:readonly THREE.Matrix4[];
  color:string;
  displayStyle:AssemblyDisplayStyle;
  children:ReactNode;
}) {
  const mesh=useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(()=>{
    if(!mesh.current) return;
    matrices.forEach((matrix,index)=>mesh.current!.setMatrixAt(index,matrix));
    mesh.current.instanceMatrix.needsUpdate=true;
    mesh.current.computeBoundingSphere();
  },[matrices]);
  if(!matrices.length) return null;
  return <instancedMesh ref={mesh} args={[undefined,undefined,matrices.length]}
    raycast={()=>null}>
    {children}
    <SolderSurface color={color} displayStyle={displayStyle}/>
  </instancedMesh>;
}

export function ComponentSolderJoints({board,placement,footprint,solderedSites,
  displayStyle='shaded',showSolder=true}:{
  board:BoardDefinition;
  placement:ComponentPlacement;
  footprint:PhysicalFootprint;
  solderedSites:ReadonlySet<string>;
  displayStyle?:AssemblyDisplayStyle;
  showSolder?:boolean;
}) {
  const attachments=useMemo(()=>componentLeadAttachments(board,placement,footprint),
    [board,placement,footprint]);
  const {leads,fillets}=useMemo(()=>componentSolderInstances(
    attachments,board,placement.side,solderedSites,showSolder),
  [attachments,board,placement.side,solderedSites,showSolder]);
  return <group>
    <InstancedSolderParts matrices={leads} color={LEAD_COLOR}
      displayStyle={displayStyle}>
      <cylinderGeometry args={[1,1,1,12]}/>
    </InstancedSolderParts>
    <InstancedSolderParts matrices={fillets} color={SOLDER_COLOR}
      displayStyle={displayStyle}>
      <sphereGeometry args={[1,24,12]}/>
    </InstancedSolderParts>
  </group>;
}
