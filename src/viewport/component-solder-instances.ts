import * as THREE from 'three';
import type {BoardDefinition, ComponentPlacement} from '../domain/document';
import type {ComponentLeadAttachment} from '../domain/component-leads';

type Point=[number,number,number];

/** Segments shorter than this are skipped, as the per-mesh renderer did. */
export const MIN_LEAD_SEGMENT_MM=0.01;

/**
 * Illustrative lead path for one through-hole pin: an optional vertical stub
 * above the pad, a (possibly bent) run to the hole entry, and the straight
 * leg through the board. These are simple lead cylinders, NOT deformations of
 * an imported manufacturer's STEP/GLB model.
 *
 * @returns Ordered `[from,to]` pairs in board-local millimetres.
 */
export function componentLeadPath(
  site:ComponentLeadAttachment,board:BoardDefinition,side:ComponentPlacement['side'],
):[Point,Point][] {
  const n=side==='top'?1:-1;
  const surface=side==='top'?0:-board.thicknessMm;
  const [px,,pz]=site.padWorld;
  const [hx,,hz]=site.holeWorld;
  const start:Point=[px,surface+n*1.55,pz];
  const knee:Point=[px,surface+n*0.85,pz];
  const entry:Point=[hx,surface+n*0.26,hz];
  const exit:Point=[hx,surface-n*(board.thicknessMm+0.24),hz];
  return [
    ...(site.bent?[[start,knee] as [Point,Point]]:[]),
    [site.bent?knee:start,entry],
    [entry,exit],
  ];
}

/**
 * Instance matrix mapping a unit cylinder (radius 1, height 1, centred on
 * the origin along +Y) onto the segment `from`-`to` with the given radius.
 *
 * @returns `null` for segments shorter than {@link MIN_LEAD_SEGMENT_MM}.
 */
export function leadSegmentMatrix(from:Point,to:Point,radius:number):THREE.Matrix4|null {
  const a=new THREE.Vector3(...from),b=new THREE.Vector3(...to);
  const delta=b.clone().sub(a);
  const length=delta.length();
  if(length<MIN_LEAD_SEGMENT_MM) return null;
  const quaternion=new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0,1,0),delta.normalize());
  return new THREE.Matrix4().compose(a.add(b).multiplyScalar(0.5),quaternion,
    new THREE.Vector3(radius,length,radius));
}

/**
 * Instance matrices for every lead segment and solder fillet of one placed
 * component, so the whole component draws as two instanced meshes.
 *
 * Fillets go on both pad faces of each occupied hole, once per hole: pads
 * sharing a hole do not stack fillets, and holes already soldered by a wire
 * (`solderedSites`, keyed `column:row`) get none.
 *
 * @returns `leads` maps a unit cylinder, `fillets` a unit sphere.
 */
export function componentSolderInstances(
  attachments:readonly ComponentLeadAttachment[],board:BoardDefinition,
  side:ComponentPlacement['side'],solderedSites:ReadonlySet<string>,showSolder:boolean,
):{leads:THREE.Matrix4[];fillets:THREE.Matrix4[]} {
  const leads:THREE.Matrix4[]=[];
  const fillets:THREE.Matrix4[]=[];
  const seenHoles=new Set<string>();
  const filletRadius=Math.min(board.padOuterRadiusMm*0.83,board.holeRadiusMm+0.30);
  const filletScale=new THREE.Vector3(filletRadius,0.15,filletRadius);
  const identity=new THREE.Quaternion();
  for(const site of attachments) {
    for(const [from,to] of componentLeadPath(site,board,side)) {
      const matrix=leadSegmentMatrix(from,to,site.leadRadiusMm);
      if(matrix) leads.push(matrix);
    }
    const key=`${site.hole.column}:${site.hole.row}`;
    const first=!seenHoles.has(key);
    seenHoles.add(key);
    if(!showSolder||!first||solderedSites.has(key)) continue;
    const [x,,z]=site.holeWorld;
    fillets.push(
      new THREE.Matrix4().compose(new THREE.Vector3(x,0.10,z),identity,filletScale),
      new THREE.Matrix4().compose(new THREE.Vector3(x,-board.thicknessMm-0.10,z),
        identity,filletScale),
    );
  }
  return {leads,fillets};
}
