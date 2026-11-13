import * as THREE from 'three';
import type {AssemblyDisplayStyle} from '../app/assembly-view-settings';

/** The GLB conversion already contains tessellated surfaces. EdgesGeometry
 * discards coplanar triangle seams and selects only feature creases.
 * One cached edges buffer per source geometry, reused by all GLB instances. */
const featureEdgeCache=new WeakMap<THREE.BufferGeometry,THREE.EdgesGeometry>();
export const FEATURE_EDGE_ANGLE_DEG=30;

export function featureEdgesFor(
  geometry:THREE.BufferGeometry,
):THREE.EdgesGeometry {
  let edges=featureEdgeCache.get(geometry);
  if(!edges) {
    edges=new THREE.EdgesGeometry(geometry,FEATURE_EDGE_ANGLE_DEG);
    featureEdgeCache.set(geometry,edges);
  }
  return edges;
}

export const FEATURE_EDGE_MATERIAL=new THREE.LineBasicMaterial({
  color:'#28394d',transparent:true,opacity:0.92,depthTest:true,
  depthWrite:false,toneMapped:false,
});

export function makeDisplayMaterial(
  source:THREE.Material,
  style:AssemblyDisplayStyle,
  options?:{preview?:boolean;highlight?:boolean;selected?:boolean;warning?:boolean;buildWarning?:boolean},
):THREE.Material {
  const preview=options?.preview??false;
  const highlighted=options?.highlight??false;
  const selected=options?.selected??false;
  const warning=options?.warning??false;
  const buildWarning=options?.buildWarning??false;
  if(style==='shaded' && !preview && !highlighted && !selected && !buildWarning) return source;
  let material:THREE.Material;
  if(style==='unshaded' || style==='wireframe') {
    const original=source as THREE.MeshStandardMaterial;
    material=new THREE.MeshBasicMaterial({
      color:original.color?.clone()??new THREE.Color('#9aa5b5'),
      map:original.map??null,
      alphaMap:original.alphaMap??null,
      side:source.side,
      opacity:source.opacity,
      transparent:source.transparent,
      alphaTest:original.alphaTest??0,
      vertexColors:original.vertexColors??false,
      wireframe:style==='wireframe',
      toneMapped:false,
    });
  } else {
    material=source.clone();
  }

  if(style==='transparent-edges') {
    material.transparent=true;
    material.opacity=Math.min(material.opacity,0.23);
    material.depthWrite=false;
    material.side=THREE.DoubleSide;
  }
  if(preview) {
    material.transparent=true;
    material.opacity=Math.min(material.opacity,0.42);
    material.depthWrite=false;
  }
  const colorMaterial=material as THREE.MeshStandardMaterial;
  if(buildWarning && colorMaterial.color) {
    colorMaterial.color.set('#f6cb46');
    colorMaterial.map=null;
    colorMaterial.vertexColors=false;
    if (colorMaterial.emissive) {
      colorMaterial.emissive.set('#795300');
      colorMaterial.emissiveIntensity=0.25;
    }
  } else if(colorMaterial.color && (preview||highlighted||selected)) {
    colorMaterial.color.lerp(
      new THREE.Color(warning?'#f7af46':selected?'#54df93':'#7bc6ff'),
      selected?0.42:highlighted?0.29:0.22,
    );
  }
  if((highlighted||selected) && 'emissive' in colorMaterial && colorMaterial.emissive) {
    colorMaterial.emissive.lerp(
      new THREE.Color(selected?'#37d87d':'#83cfff'),0.6);
    colorMaterial.emissiveIntensity=0.27;
  }
  return material;
}
