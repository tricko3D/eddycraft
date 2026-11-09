import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import type {PhysicalFootprint} from '../domain/document';
import {footprintBodyRaycast,insideFootprintPad} from './footprint-picking';

const footprint:PhysicalFootprint={
  id:'Test:3pin',boundsMm:[-5,-3,5,3],anchorPad:'1',
  graphics:[],models:[],
  pads:[-2,2,4.9].map((x,i)=>({
    number:String(i+1),kind:'thru_hole',shape:'circle',
    atMm:[x,0] as [number,number],rotationDeg:0,
    sizeMm:[1.8,1.8] as [number,number],drillMm:[.8,.8] as [number,number],
    layers:['*.Cu'],
  })),
};
function rayHits(x:number,z:number,underside=false):number{
  const mesh=new THREE.Mesh(
    new THREE.PlaneGeometry(10,6),
    new THREE.MeshBasicMaterial({side:THREE.DoubleSide,transparent:true,opacity:0}),
  );
  mesh.rotation.x=-Math.PI/2;
  mesh.raycast=footprintBodyRaycast(footprint,0,0);
  mesh.updateMatrixWorld(true);
  const origin=new THREE.Vector3(x,underside?-10:10,z);
  const direction=new THREE.Vector3(0,underside?1:-1,0);
  const hits=new THREE.Raycaster(origin,direction).intersectObject(mesh);
  mesh.geometry.dispose();
  mesh.material.dispose();
  return hits.length;
}
describe('footprint picker pad passthrough',()=>{
  it('selects the footprint body away from drilled pads on either face',()=>{
    expect(rayHits(0,0)).toBeGreaterThan(0);
    expect(rayHits(0,0,true)).toBeGreaterThan(0);
  });
  it('ignores KiCad pads so lower board-hole hits receive the pointer',()=>{
    for(const x of [-2,2,4.9]){
      expect(rayHits(x,0)).toBe(0);
      expect(rayHits(x,0,true)).toBe(0);
    }
  });
  it('allows pads overlapping the body boundary, without malformed geometry',()=>{
    expect(insideFootprintPad(footprint,4.9,0)).toBe(true);
    expect(rayHits(4.9,0)).toBe(0);
    expect(rayHits(8,0)).toBe(0);
  });
  it('honours rectangular pad orientation',()=>{
    const rotated:PhysicalFootprint={...footprint,pads:[{
      ...footprint.pads[0],atMm:[0,0],sizeMm:[3,.6],rotationDeg:90,
    }]};
    expect(insideFootprintPad(rotated,0,1.1)).toBe(true);
    expect(insideFootprintPad(rotated,1.1,0)).toBe(false);
  });
});
