import * as THREE from 'three';
import type {PhysicalFootprint} from '../domain/document';

/**
 * The footprint body is selectable in CAD Select/Move, but the physical pad
 * locations must remain click-through so the board's hole hit targets can
 * receive hover/click events. Invisible materials still raycast, so a plain
 * rectangle would steal every pin click, even in footprint-only view.
 *
 * Shape-local Y is -footprint Z because the picker is rotated -90° about X
 * to sit on the XZ board plane.
 */
export function footprintSelectionShape(
  footprint:Pick<PhysicalFootprint,'boundsMm'|'pads'>,
):THREE.Shape {
  const [left,top,right,bottom]=footprint.boundsMm;
  const l=Math.min(left,right),r=Math.max(left,right);
  const t=Math.min(top,bottom),b=Math.max(top,bottom);
  const cx=(l+r)/2,cz=(t+b)/2;
  const halfWidth=Math.max(.175,(r-l)/2);
  const halfDepth=Math.max(.175,(b-t)/2);
  const shape=new THREE.Shape();
  shape.moveTo(cx-halfWidth,-cz-halfDepth);
  shape.lineTo(cx+halfWidth,-cz-halfDepth);
  shape.lineTo(cx+halfWidth,-cz+halfDepth);
  shape.lineTo(cx-halfWidth,-cz+halfDepth);
  shape.closePath();

  for(const pad of footprint.pads){
    if(!Number.isFinite(pad.atMm[0])||!Number.isFinite(pad.atMm[1]))continue;
    // Copper pads, through-hole drills and nearby board holes must remain
    // addressable. The radius covers the entire pad plus pointer tolerance.
    const rx=Math.max(.5,pad.sizeMm[0]/2+.22);
    const rz=Math.max(.5,pad.sizeMm[1]/2+.22);
    const cutout=new THREE.Path();
    cutout.absellipse(pad.atMm[0],-pad.atMm[1],rx,rz,0,Math.PI*2,true,0);
    shape.holes.push(cutout);
  }
  return shape;
}
