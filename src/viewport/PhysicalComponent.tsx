import { useEffect, useMemo } from 'react';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import type {
  PhysicalFootprint, PhysicalGraphic, PhysicalModel, PhysicalPad,
} from '../domain/document';
import type { ModelRecord, LoadedPart } from './model-assets';
import type { AssemblyDisplayStyle } from '../app/assembly-view-settings';
import { FEATURE_EDGE_MATERIAL, featureEdgesFor, makeDisplayMaterial } from './display-material';

const RAD = Math.PI / 180;
// GLB/glTF uses metres; ProtoCad's CAD world uses millimetres.
const GLTF_METRES_TO_MM = 1000;

export function footprintAnchor(footprint: PhysicalFootprint): [number, number] {
  const pad = footprint.pads.find(p => p.number === footprint.anchorPad);
  return pad ? pad.atMm : [0, 0];
}

function PartMesh({ part, model, preview = false, warning = false, highlight = false }: {
  part: LoadedPart; model: PhysicalModel; preview?: boolean; warning?: boolean;
  highlight?: boolean;
}) {
  // Clone only the node hierarchy. Shared meshes/materials stay in the
  // resource cache, so multiple instances do not multiply GPU geometry.
  const object = useMemo(() => {
    const cloned = part.scene.clone(true);
    if (preview || highlight) {
      cloned.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        const clone = (original: THREE.Material): THREE.Material => {
          const material = original.clone();
          if (preview) {
            material.transparent = true;
            material.opacity = 0.42;
            material.depthWrite = false;
          }
          const standard = material as THREE.MeshStandardMaterial;
          if (standard.color) standard.color.lerp(new THREE.Color(
            warning ? '#f7af46' : '#7bc6ff'), highlight ? 0.29 : 0.22);
          if (highlight && 'emissive' in standard && standard.emissive) {
            standard.emissive.lerp(new THREE.Color('#83cfff'), 0.6);
            standard.emissiveIntensity = 0.27;
          }
          return material;
        };
        node.material = Array.isArray(node.material)
          ? node.material.map(clone) : clone(node.material);
      });
    }
    return cloned;
  }, [part.scene, preview, warning, highlight]);
  useEffect(() => () => {
    if (!preview && !highlight) return;
    object.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) material.dispose();
    });
  }, [object, preview, highlight]);
  return (
    <group position={[model.offsetMm[0], model.offsetMm[2], model.offsetMm[1]]}
      rotation={[model.rotationDeg[0] * RAD, -model.rotationDeg[2] * RAD, model.rotationDeg[1] * RAD]}>
      <primitive object={object} scale={[
        model.scale[0] * GLTF_METRES_TO_MM,
        model.scale[2] * GLTF_METRES_TO_MM,
        model.scale[1] * GLTF_METRES_TO_MM,
      ]} />
    </group>
  );
}

function PadShape({ pad, preview = false }: { pad: PhysicalPad; preview?: boolean }) {
  const through = pad.drillMm !== null;
  const inner = through ? Math.max(0.04, Math.min(pad.drillMm![0], pad.drillMm![1]) / 2) : 0;
  const outer = Math.max(inner + 0.09, Math.min(pad.sizeMm[0], pad.sizeMm[1]) / 2);
  const padColor = pad.kind === 'np_thru_hole' ? '#73869a' : '#c7984c';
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

function FootprintLayer({ footprint, preview = false }: { footprint: PhysicalFootprint; preview?: boolean }) {
  const layers = footprint.graphics.filter(g =>
    ['F.Fab', 'B.Fab', 'F.CrtYd', 'B.CrtYd'].includes(g.layer));
  return (
    <group>
      {footprint.pads.map((pad, index) =>
        <PadShape key={`${pad.number}:${index}`} pad={pad} preview={preview} />)}
      {layers.map((graphic,index) => {
        const points = pointsFor(graphic);
        return points.length >= 2 && <Line key={index} points={points}
          color={graphic.layer.endsWith('CrtYd') ? '#8a9ab3' : '#607990'}
          lineWidth={1.1} transparent opacity={preview ? 0.45 : 0.85} />;
      })}
    </group>
  );
}

/** Render the KiCad models with their individual local offsets, rotations
 * and scales. When models are unavailable, show only actual footprint pads. */
export function ComponentGeometry({
  footprint, record, showFootprint = false, preview = false, warning = false, highlight = false,
}: {
  footprint?: PhysicalFootprint;
  record?: ModelRecord;
  showFootprint?: boolean;
  preview?: boolean;
  warning?: boolean;
  highlight?: boolean;
}) {
  if (!footprint) return (
    <mesh rotation={[-Math.PI / 2,0,0]}>
      <ringGeometry args={[1.5,2.2,32]} />
      <meshBasicMaterial color={warning ? '#f4ad40' : '#b88c56'}
        side={THREE.DoubleSide} transparent={preview} opacity={preview ? 0.4 : 1} />
    </mesh>
  );
  const available = record?.parts ?? [];
  return (
    <group>
      {available.map(part => {
        const model = footprint.models[part.index];
        return model && <PartMesh key={`${part.index}:${part.cacheKey}`} part={part} model={model}
          preview={preview} warning={warning} highlight={highlight} />;
      })}
      {(showFootprint || available.length === 0) &&
        <FootprintLayer footprint={footprint} preview={preview} />}
    </group>
  );
}

export function SelectionOutline({ footprint }: { footprint?: PhysicalFootprint }) {
  if (!footprint) return null;
  const [left,top,right,bottom] = footprint.boundsMm;
  return (
    <Line points={[[left,0.3,top],[right,0.3,top],[right,0.3,bottom],
      [left,0.3,bottom],[left,0.3,top]]}
      color="#e3a241" lineWidth={2} />
  );
}
