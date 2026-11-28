import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {DEFAULT_BOARD,type ComponentPlacement,type PhysicalFootprint} from '../domain/document';
import {componentLeadAttachments} from '../domain/component-leads';
import {componentLeadPath,componentSolderInstances,leadSegmentMatrix} from './component-solder-instances';

const board=DEFAULT_BOARD;
const placement:ComponentPlacement={
  componentId:'cap',anchorHole:{column:9,row:6},
  rotationQuarterTurns:0,side:'top',
};
const pad=(number:string,x:number)=>({number,kind:'thru_hole' as const,shape:'circle' as const,
  atMm:[x,0] as [number,number],rotationDeg:0,sizeMm:[1.6,1.6] as [number,number],
  drillMm:[0.8,0.8] as [number,number],layers:['*.Cu']});
// Pad 2 sits 0.96 mm off the grid, so its lead needs a bend.
const capacitor:PhysicalFootprint={
  id:'Capacitor:Radial3.5',anchorPad:'1',boundsMm:[-1,-2,4.5,2],
  graphics:[],models:[],pads:[pad('1',0),pad('2',3.5)],
};

/** World vertices of the former per-mesh lead: an explicitly sized cylinder
 * placed at the segment centre and rotated from +Y onto the segment. */
function legacyLeadVertices(from:THREE.Vector3,to:THREE.Vector3,radius:number):THREE.Vector3[] {
  const delta=to.clone().sub(from);
  const geometry=new THREE.CylinderGeometry(radius,radius,delta.length(),12);
  const mesh=new THREE.Mesh(geometry);
  mesh.position.copy(from.clone().add(to).multiplyScalar(0.5));
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());
  mesh.updateMatrixWorld();
  const position=geometry.attributes.position;
  return Array.from({length:position.count},(_,i)=>
    new THREE.Vector3().fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld));
}

describe('instanced component solder geometry',()=>{
  it('places a unit cylinder exactly where the former sized lead cylinder was',()=>{
    const from=new THREE.Vector3(1.2,1.55,-3.4),to=new THREE.Vector3(2.16,0.26,-3.4);
    const matrix=leadSegmentMatrix(from.toArray(),to.toArray(),0.31)!;
    const unit=new THREE.CylinderGeometry(1,1,1,12).attributes.position;
    const legacy=legacyLeadVertices(from,to,0.31);
    expect(unit.count).toBe(legacy.length);
    for(let i=0;i<unit.count;i++) {
      const instanced=new THREE.Vector3().fromBufferAttribute(unit,i).applyMatrix4(matrix);
      expect(instanced.distanceTo(legacy[i])).toBeLessThan(1e-6);
    }
  });

  it('skips degenerate lead segments like the per-mesh renderer',()=>{
    expect(leadSegmentMatrix([0,0,0],[0,0.005,0],0.3)).toBeNull();
  });

  it('keeps three segments for a bent lead and two for a straight one, on both faces',()=>{
    for(const side of ['top','bottom'] as const) {
      const sites=componentLeadAttachments(board,{...placement,side},capacitor);
      expect(sites.map(site=>site.bent)).toEqual([false,true]);
      expect(componentLeadPath(sites[0],board,side)).toHaveLength(2);
      expect(componentLeadPath(sites[1],board,side)).toHaveLength(3);
      const {leads}=componentSolderInstances(sites,board,side,new Set(),true);
      expect(leads).toHaveLength(5);
    }
  });

  it('puts one fillet on each pad face per hole at the former positions',()=>{
    const sites=componentLeadAttachments(board,placement,capacitor);
    const {fillets}=componentSolderInstances(sites,board,'top',new Set(),true);
    expect(fillets).toHaveLength(4);
    const radius=Math.min(board.padOuterRadiusMm*0.83,board.holeRadiusMm+0.30);
    const [x,,z]=sites[0].holeWorld;
    const position=new THREE.Vector3(),scale=new THREE.Vector3(),rotation=new THREE.Quaternion();
    fillets[0].decompose(position,rotation,scale);
    expect(position.toArray()).toEqual([x,0.10,z]);
    expect(scale.x).toBeCloseTo(radius);
    expect(scale.y).toBeCloseTo(0.15);
    fillets[1].decompose(position,rotation,scale);
    expect(position.y).toBeCloseTo(-board.thicknessMm-0.10);
  });

  it('never stacks fillets on a shared hole or one already soldered by a wire',()=>{
    const sites=componentLeadAttachments(board,placement,capacitor);
    const shared=[sites[0],{...sites[1],hole:sites[0].hole,holeWorld:sites[0].holeWorld}];
    expect(componentSolderInstances(shared,board,'top',new Set(),true).fillets).toHaveLength(2);
    const wired=new Set([`${sites[1].hole.column}:${sites[1].hole.row}`]);
    expect(componentSolderInstances(sites,board,'top',wired,true).fillets).toHaveLength(2);
  });

  it('keeps the leads but drops all fillets when solder is hidden',()=>{
    const sites=componentLeadAttachments(board,placement,capacitor);
    const hidden=componentSolderInstances(sites,board,'top',new Set(),false);
    expect(hidden.fillets).toEqual([]);
    expect(hidden.leads).toHaveLength(5);
  });
});
