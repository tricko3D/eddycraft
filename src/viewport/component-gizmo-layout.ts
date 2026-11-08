import * as THREE from 'three';
import type {
  BoardDefinition, ComponentPlacement, PhysicalFootprint,
} from '../domain/document';
import { componentFrame } from '../domain/physical-placement';
import type { ModelRecord } from './model-assets';

const RAD = Math.PI / 180;
const METERS_TO_MM = 1000;
const modelBoundsCache = new WeakMap<ModelRecord,WeakMap<PhysicalFootprint,THREE.Box3>>();

export interface GizmoLayout {
  /** Planar ring and movement handles share this board-face height. */
  center: [number,number,number];
  /** Identical board-face plane to center, never a separate height. */
  base: [number,number,number];
  /** Flip controls sit beyond the top surface, on the outer side. */
  top: [number,number,number];
  radius: number;
}

/** Calculate placement controls from the *rendered* GLB geometry, including
 * KiCad offsets and scale, not from pad 1 or the footprint's origin.
 * The resulting ring is deliberately compact rather than enclosing an
 * arbitrarily long ESP32 module. */
export function componentGizmoLayout(
  board:BoardDefinition, placement:ComponentPlacement,
  footprint?:PhysicalFootprint, record?:ModelRecord,
):GizmoLayout {
  const frame=componentFrame(board,placement,footprint);
  const bounds=new THREE.Box3();
  let hasModel=false;
  if (footprint && record?.parts.length) {
    // GLB bounding-box traversal is expensive on large KiCad modules. The
    // model is immutable in the resource cache, so compute it only once per
    // actual loaded model and resolved footprint, not on every pointer move.
    const cached=modelBoundsCache.get(record)?.get(footprint);
    if (cached) {
      bounds.copy(cached);
      hasModel=true;
    } else {
      const root=new THREE.Group();
      for (const part of record.parts) {
        const model=footprint.models[part.index];
        if (!model) continue;
        const transform=new THREE.Group();
        transform.position.set(model.offsetMm[0],model.offsetMm[2],model.offsetMm[1]);
        transform.rotation.set(
          model.rotationDeg[0]*RAD,-model.rotationDeg[2]*RAD,
          model.rotationDeg[1]*RAD,
        );
        const scene=part.scene.clone(true);
        scene.scale.set(
          model.scale[0]*METERS_TO_MM,
          model.scale[2]*METERS_TO_MM,
          model.scale[1]*METERS_TO_MM,
        );
        transform.add(scene);
        root.add(transform);
      }
      bounds.setFromObject(root);
      hasModel=!bounds.isEmpty();
      if (hasModel) {
        let keyed=modelBoundsCache.get(record);
        if (!keyed) {
          keyed=new WeakMap<PhysicalFootprint,THREE.Box3>();
          modelBoundsCache.set(record,keyed);
        }
        keyed.set(footprint,bounds.clone());
      }
    }
  }
  if (!hasModel) {
    const [l,t,r,b]=footprint?.boundsMm??[-3,-3,3,3];
    bounds.min.set(l,0,t);
    bounds.max.set(r,2,b);
  }
  const midpoint=bounds.getCenter(new THREE.Vector3());
  const extent=bounds.getSize(new THREE.Vector3());
  const localX=midpoint.x-frame.anchor[0];
  const localZ=midpoint.z-frame.anchor[1];
  const c=Math.cos(frame.rotationY),s=Math.sin(frame.rotationY);
  const x=frame.position[0]+localX*c+localZ*s;
  const z=frame.position[2]-localX*s+localZ*c;
  // Both controls lie in the exact board-face plane, not at model midpoint
  // and base. No mesh thickness and no artificially introduced Y offset.
  const planeY=frame.position[1];
  const topY=frame.position[1]+frame.normal*(Math.max(0,bounds.max.y)+3);
  const radius=Math.max(3.5,Math.min(12,Math.min(extent.x,extent.z)*0.46+1.6));
  return {
    center:[x,planeY,z],
    base:[x,planeY,z],
    top:[x,topY,z],
    radius,
  };
}
