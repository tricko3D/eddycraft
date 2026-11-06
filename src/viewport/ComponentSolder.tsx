import { useMemo } from 'react';
import * as THREE from 'three';
import type { BoardDefinition, ComponentPlacement, PhysicalFootprint, WirePath } from '../domain/document';
import { componentLeadAttachments, type ComponentLeadAttachment } from '../domain/component-leads';
import { solderedHoleSites } from '../domain/solder';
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


function LeadSegment({ from, to, radius, displayStyle }: {
  from:[number,number,number];
  to:[number,number,number];
  radius:number;
  displayStyle:AssemblyDisplayStyle;
}) {
  const geometry=useMemo(()=>{
    const a=new THREE.Vector3(...from),b=new THREE.Vector3(...to);
    const delta=b.clone().sub(a);
    return {
      center:a.add(b).multiplyScalar(0.5),
      length:delta.length(),
      quaternion:new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0,1,0),delta.normalize(),
      ),
    };
  },[from[0],from[1],from[2],to[0],to[1],to[2]]);
  if (geometry.length<0.01) return null;
  return <mesh position={geometry.center} quaternion={geometry.quaternion}
    raycast={()=>null}>
    <cylinderGeometry args={[radius,radius,geometry.length,12]}/>
    <SolderSurface color={LEAD_COLOR} displayStyle={displayStyle}/>
  </mesh>;
}

/** A small illustrative bend connects the footprint pad axis to its nearest
 * available drilled hole. These are simple lead cylinders, NOT deformations
 * of an imported manufacturer's STEP/GLB model. */
function BentComponentLead({ site, board, side, displayStyle }: {
  site:ComponentLeadAttachment;
  board:BoardDefinition;
  side:ComponentPlacement['side'];
  displayStyle:AssemblyDisplayStyle;
}) {
  const n=side==='top'?1:-1;
  const surface=side==='top'?0:-board.thicknessMm;
  const [px,,pz]=site.padWorld;
  const [hx,,hz]=site.holeWorld;
  const start:[number,number,number]=[px,surface+n*1.55,pz];
  const knee:[number,number,number]=[px,surface+n*0.85,pz];
  const entry:[number,number,number]=[hx,surface+n*0.26,hz];
  const exit:[number,number,number]=[hx,surface-n*(board.thicknessMm+0.24),hz];
  return <group>
    {site.bent && <LeadSegment from={start} to={knee}
      radius={site.leadRadiusMm} displayStyle={displayStyle}/>}
    <LeadSegment from={site.bent?knee:start} to={entry}
      radius={site.leadRadiusMm} displayStyle={displayStyle}/>
    <LeadSegment from={entry} to={exit}
      radius={site.leadRadiusMm} displayStyle={displayStyle}/>
  </group>;
}

function SolderFillet({ site, board, displayStyle }: {
  site:ComponentLeadAttachment;
  board:BoardDefinition;
  displayStyle:AssemblyDisplayStyle;
}) {
  const [x,,z]=site.holeWorld;
  const radius=Math.min(board.padOuterRadiusMm*0.83,board.holeRadiusMm+0.30);
  return <group position={[x,0,z]}>
    <mesh position={[0,0.10,0]} scale={[radius,0.15,radius]}
      raycast={()=>null}>
      <sphereGeometry args={[1,24,12]}/>
      <SolderSurface color={SOLDER_COLOR} displayStyle={displayStyle}/>
    </mesh>
    <mesh position={[0,-board.thicknessMm-0.10,0]}
      scale={[radius,0.15,radius]} raycast={()=>null}>
      <sphereGeometry args={[1,24,12]}/>
      <SolderSurface color={SOLDER_COLOR} displayStyle={displayStyle}/>
    </mesh>
  </group>;
}

export function ComponentSolderJoints({board,placement,footprint,wires,
  displayStyle='shaded'}:{
  board:BoardDefinition;
  placement:ComponentPlacement;
  footprint:PhysicalFootprint;
  wires:WirePath[];
  displayStyle?:AssemblyDisplayStyle;
}) {
  const attachments=useMemo(()=>componentLeadAttachments(board,placement,footprint),
    [board,placement,footprint]);
  const solderFromWires=useMemo(()=>{
    const keys=new Set<string>();
    for(const wire of wires) for(const hole of solderedHoleSites(wire))
      keys.add(`${hole.column}:${hole.row}`);
    return keys;
  },[wires]);

  // Ambiguous overlapping pads can occupy a single hole. Avoid stacked
  // fillets even though placement validation already reports this issue.
  const seenHoles=new Set<string>();
  return <group>
    {attachments.map(site=>{
      const key=`${site.hole.column}:${site.hole.row}`;
      const first=!seenHoles.has(key);
      seenHoles.add(key);
      return <group key={site.padIndex}>
        <BentComponentLead site={site} board={board}
          side={placement.side} displayStyle={displayStyle}/>
        {first && !solderFromWires.has(key) &&
          <SolderFillet site={site} board={board} displayStyle={displayStyle}/>}
      </group>;
    })}
  </group>;
}
