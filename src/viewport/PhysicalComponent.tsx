import { useEffect, useMemo } from 'react';
import { Line } from '@react-three/drei';
import {useFrame} from '@react-three/fiber';
import * as THREE from 'three';
import type {
  PhysicalFootprint, PhysicalGraphic, PhysicalModel, PhysicalPad,
} from '../domain/document';
import type { ModelRecord, LoadedPart } from './model-assets';
import type { AssemblyDisplayStyle } from '../app/assembly-view-settings';
import { FEATURE_EDGE_MATERIAL, featureEdgesFor, makeDisplayMaterial } from './display-material';

const RAD = Math.PI / 180;
// GLB/glTF uses metres; Protobo's CAD world uses millimetres.
const GLTF_METRES_TO_MM = 1000;

export function footprintAnchor(footprint: PhysicalFootprint): [number, number] {
  const pad = footprint.pads.find(p => p.number === footprint.anchorPad);
  return pad ? pad.atMm : [0, 0];
}

function PartMesh({ part, model, preview = false, warning = false, buildWarning = false, highlight = false,
  selected = false, displayStyle = 'shaded' }: {
  part: LoadedPart; model: PhysicalModel; preview?: boolean; warning?: boolean;
  buildWarning?: boolean;
  highlight?: boolean; selected?:boolean; displayStyle?:AssemblyDisplayStyle;
}) {
  // Hover must never replace the raycastable GLB: that invalidates the active
  // R3F intersection and creates a pointer-over/out feedback loop.
  const object=useMemo(()=>{
    const cloned=part.scene.clone(true);
    const meshes:THREE.Mesh[]=[];
    cloned.traverse(node=>{
      if(!(node instanceof THREE.Mesh))return;
      meshes.push(node);
      if(displayStyle==='shaded'&&!preview&&!selected&&!buildWarning)return;
      const make=(source:THREE.Material)=>makeDisplayMaterial(source,displayStyle,{
        preview,highlight:false,selected,warning,buildWarning,
      });
      node.material=Array.isArray(node.material)
        ?node.material.map(make):make(node.material);
    });
    if(displayStyle==='transparent-edges')for(const mesh of meshes){
      if(!(mesh.geometry instanceof THREE.BufferGeometry))continue;
      const edges=new THREE.LineSegments(
        featureEdgesFor(mesh.geometry),FEATURE_EDGE_MATERIAL);
      edges.raycast=()=>null;
      mesh.add(edges);
    }
    return cloned;
  },[part.scene,preview,warning,buildWarning,displayStyle,selected]);

  // Hover remains a separate, non-raycast overlay. Replacing the actual
  // raycastable mesh on pointer-over causes a pointer-over/out feedback loop.
  // Unlike selection, this overlay exists only during an active hover.
  const hoverObject=useMemo(()=>{
    if(!highlight)return null;
    const cloned=part.scene.clone(true);
    cloned.traverse(node=>{
      if(!(node instanceof THREE.Mesh))return;
      const make=(source:THREE.Material)=>makeDisplayMaterial(source,displayStyle,{
        preview:false,highlight:true,warning:false,
      });
      node.material=Array.isArray(node.material)
        ?node.material.map(make):make(node.material);
      node.raycast=()=>null;
      node.renderOrder=18;
    });
    return cloned;
  },[part.scene,displayStyle,highlight]);
  useEffect(()=>()=>{
    if(displayStyle==='shaded'&&!preview&&!selected&&!buildWarning)return;
    object.traverse(node=>{
      if(!(node instanceof THREE.Mesh))return;
      for(const material of Array.isArray(node.material)?node.material:[node.material])
        material.dispose();
    });
  },[object,displayStyle,preview,selected,buildWarning]);
  useEffect(()=>()=>{
    hoverObject?.traverse(node=>{
      if(!(node instanceof THREE.Mesh))return;
      for(const material of Array.isArray(node.material)?node.material:[node.material])
        material.dispose();
    });
  },[hoverObject]);

  const scale:[number,number,number]=[
    model.scale[0]*GLTF_METRES_TO_MM,
    model.scale[2]*GLTF_METRES_TO_MM,
    model.scale[1]*GLTF_METRES_TO_MM,
  ];
  return <group position={[model.offsetMm[0],model.offsetMm[2],model.offsetMm[1]]}
    rotation={[model.rotationDeg[0]*RAD,-model.rotationDeg[2]*RAD,
      model.rotationDeg[1]*RAD]}>
    <primitive object={object} scale={scale}/>
    {highlight&&hoverObject&&<primitive object={hoverObject}
      scale={[scale[0]*1.001,scale[1]*1.001,scale[2]*1.001]}/>}
  </group>;
}

function PadShape({ pad, preview = false, selected = false }: {
  pad: PhysicalPad; preview?: boolean; selected?:boolean;
}) {
  const through = pad.drillMm !== null;
  const inner = through ? Math.max(0.04, Math.min(pad.drillMm![0], pad.drillMm![1]) / 2) : 0;
  const outer = Math.max(inner + 0.09, Math.min(pad.sizeMm[0], pad.sizeMm[1]) / 2);
  const padColor = selected?'#56d88c':
    pad.kind === 'np_thru_hole' ? '#73869a' : '#c7984c';
  const oval = pad.shape === 'oval';
  const ellipsoidScale: [number, number, number] = [
    pad.sizeMm[0] / (2 * outer), pad.sizeMm[1] / (2 * outer), 1,
  ];
  return (
    <group position={[pad.atMm[0], 0.12, pad.atMm[1]]}
      rotation={[0, -pad.rotationDeg * RAD, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}
        scale={through || oval ? ellipsoidScale : [1, 1, 1]}>
        {through ? <ringGeometry args={[inner, outer, 24]} />
          : pad.shape === 'circle' || oval
            ? <circleGeometry args={[outer, 24]} />
            : <planeGeometry args={pad.sizeMm} />}
        <meshStandardMaterial color={padColor} side={THREE.DoubleSide}
          metalness={0.5} roughness={0.4} transparent={preview}
          opacity={preview ? 0.45 : 1} depthWrite={!preview} />
      </mesh>
    </group>
  );
}

function pointsFor(g: PhysicalGraphic): [number, number, number][] {
  const source = g.pointsMm;
  if (!source.length) return [];
  const make = (x: number, y: number): [number, number, number] => [x, 0.14, y];
  if (g.kind === 'rect' && source.length >= 2) {
    const [a, b] = source;
    return [make(a[0],a[1]),make(b[0],a[1]),make(b[0],b[1]),
      make(a[0],b[1]),make(a[0],a[1])];
  }
  if (g.kind === 'circle' && source.length >= 2) {
    const [a,b] = source;
    const radius = Math.hypot(a[0]-b[0],a[1]-b[1]);
    return Array.from({ length: 49 }, (_, i) =>
      make(a[0]+radius*Math.cos(i*Math.PI/24),a[1]+radius*Math.sin(i*Math.PI/24)));
  }
  if (g.kind === 'poly') return [...source,source[0]].map(p=>make(p[0],p[1]));
  return source.map(p => make(p[0],p[1]));
}

function FootprintLayer({ footprint, preview = false, selected = false, buildWarning = false }: {
  footprint: PhysicalFootprint; preview?: boolean; selected?:boolean; buildWarning?:boolean;
}) {
  const layers = footprint.graphics.filter(g =>
    ['F.Fab', 'B.Fab', 'F.CrtYd', 'B.CrtYd'].includes(g.layer));
  return (
    <group>
      {footprint.pads.map((pad, index) =>
        <PadShape key={`${pad.number}:${index}`} pad={pad} preview={preview}
          selected={selected} />)}
      {layers.map((graphic,index) => {
        const points = pointsFor(graphic);
        return points.length >= 2 && <Line key={index} points={points}
          color={buildWarning ? '#f6cb46' : graphic.layer.endsWith('CrtYd') ? '#8a9ab3' : '#607990'}
          lineWidth={1.1} transparent opacity={preview ? 0.45 : 0.85} />;
      })}
    </group>
  );
}

/** Render the KiCad models with their individual local offsets, rotations
 * and scales. When models are unavailable, show only actual footprint pads. */
export function ComponentGeometry({
  footprint, record, showFootprint = false, preview = false, warning = false, buildWarning = false, highlight = false,
  selected = false, displayStyle = 'shaded',
}: {
  footprint?: PhysicalFootprint;
  record?: ModelRecord;
  showFootprint?: boolean;
  preview?: boolean;
  warning?: boolean;
  buildWarning?: boolean;
  highlight?: boolean;
  selected?:boolean;
  displayStyle?:AssemblyDisplayStyle;
}) {
  if (!footprint) return (
    <mesh rotation={[-Math.PI / 2,0,0]}>
      <ringGeometry args={[1.5,2.2,32]} />
      <meshBasicMaterial color={buildWarning ? '#f6cb46' : warning ? '#f4ad40' : selected?'#56d88c' : '#b88c56'}
        side={THREE.DoubleSide} transparent={preview} opacity={preview ? 0.4 : 1} />
    </mesh>
  );
  const available = record?.parts ?? [];
  return (
    <group>
      {available.map(part => {
        const model = footprint.models[part.index];
        return model && <PartMesh key={`${part.index}:${part.cacheKey}`} part={part} model={model}
          preview={preview} warning={warning} buildWarning={buildWarning} highlight={highlight}
          selected={selected} displayStyle={displayStyle} />;
      })}
      {(showFootprint || available.length === 0) &&
        <FootprintLayer footprint={footprint} preview={preview} buildWarning={buildWarning}
          selected={selected} />}
    </group>
  );
}

/** Independent red additive overlay per colliding component, animated at a
 * staggered phase. The GLB geometry is shared but its glow material is owned
 * by this instance, so pulsing never mutates imported/shared model materials.
 * The overlay cannot intercept model, pad or gizmo pointer events. */
export function ComponentCollisionGlow({footprint,record,phase=0}:{
  footprint?:PhysicalFootprint;record?:ModelRecord;phase?:number;
}) {
  const glowMaterial=useMemo(()=>new THREE.MeshBasicMaterial({
    color:'#ff202b',transparent:true,opacity:0.24,depthWrite:false,
    depthTest:true,blending:THREE.AdditiveBlending,toneMapped:false,
    side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,
    polygonOffsetUnits:-2,
  }),[]);
  const glowObjects=useMemo(()=>{
    if(!footprint || !record?.parts.length)return null;
    const root=new THREE.Group();
    for(const part of record.parts){
      const model=footprint.models[part.index];
      if(!model)continue;
      const copy=part.scene.clone(true);
      copy.traverse(node=>{
        if(!(node instanceof THREE.Mesh))return;
        node.material=glowMaterial;
        node.raycast=()=>null;
        node.renderOrder=14;
      });
      const parent=new THREE.Group();
      parent.position.set(model.offsetMm[0],model.offsetMm[2],model.offsetMm[1]);
      parent.rotation.set(model.rotationDeg[0]*RAD,-model.rotationDeg[2]*RAD,
        model.rotationDeg[1]*RAD);
      parent.scale.set(
        model.scale[0]*GLTF_METRES_TO_MM*1.006,
        model.scale[2]*GLTF_METRES_TO_MM*1.006,
        model.scale[1]*GLTF_METRES_TO_MM*1.006,
      );
      parent.add(copy);
      root.add(parent);
    }
    return root.children.length?root:null;
  },[footprint,record,glowMaterial]);
  useFrame(({clock})=>{
    const pulse=(Math.sin(clock.elapsedTime*2.9+phase)+1)/2;
    // A noticeable floor ensures both colliding parts remain visibly red,
    // despite their deliberately staggered pulse phases.
    glowMaterial.opacity=0.24+0.36*pulse;
  });
  useEffect(()=>()=>glowMaterial.dispose(),[glowMaterial]);
  if(!footprint)return null;
  const [left,top,right,bottom]=footprint.boundsMm;
  const width=Math.max(0.3,right-left);
  const depth=Math.max(0.3,bottom-top);
  return <group>
    {glowObjects
      ? <primitive object={glowObjects} dispose={null}/>
      : <mesh position={[(left+right)/2,1.9,(top+bottom)/2]}
          raycast={()=>null} renderOrder={14}>
          <boxGeometry args={[width+0.55,4,depth+0.55]}/>
          <primitive object={glowMaterial} attach="material"/>
        </mesh>}
  </group>;
}
