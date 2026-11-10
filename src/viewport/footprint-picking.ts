import * as THREE from 'three';
import type {PhysicalFootprint} from '../domain/document';

type FootprintPickSource=Pick<PhysicalFootprint,'pads'>;

/** A component footprint is selectable, but its pads must remain click-through
 * so the board's drilled-hole picker can handle hover and wiring.
 * A fully transparent plane still raycasts and otherwise steals those hits.
 */
export function insideFootprintPad(
  footprint:FootprintPickSource,x:number,z:number,
):boolean {
  for(const pad of footprint.pads){
    const dx=x-pad.atMm[0],dz=z-pad.atMm[1];
    const angle=pad.rotationDeg*Math.PI/180;
    const cosine=Math.cos(angle),sine=Math.sin(angle);
    const along=dx*cosine+dz*sine;
    const across=-dx*sine+dz*cosine;
    const rx=Math.max(.5,pad.sizeMm[0]/2+.22);
    const rz=Math.max(.5,pad.sizeMm[1]/2+.22);
    if((along/rx)**2+(across/rz)**2<=1)return true;
  }
  return false;
}

/** Keep the rectangular footprint body intact for selection, including
 * connector pads reaching the courtyard edge. Ignore the mesh's hits only
 * where a KiCad pad exists, so clicks reach the physical board below it.
 * Rotation -PI/2 maps mesh-local Y to negative board Z.
 */
export function footprintBodyRaycast(
  footprint:FootprintPickSource,centerX:number,centerZ:number,
):(this:THREE.Mesh,raycaster:THREE.Raycaster,hits:THREE.Intersection[])=>void {
  return function(this:THREE.Mesh,raycaster:THREE.Raycaster,
    hits:THREE.Intersection[]):void {
    const start=hits.length;
    THREE.Mesh.prototype.raycast.call(this,raycaster,hits);
    if(hits.length===start)return;
    const inverse=new THREE.Matrix4().copy(this.matrixWorld).invert();
    for(let i=hits.length-1;i>=start;i--){
      const local=hits[i].point.clone().applyMatrix4(inverse);
      if(insideFootprintPad(footprint,centerX+local.x,centerZ-local.y))
        hits.splice(i,1);
    }
  };
}
