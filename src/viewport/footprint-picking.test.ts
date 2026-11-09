import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import type {PhysicalFootprint} from '../domain/document';
import {footprintSelectionShape} from './footprint-picking';

const footprint:PhysicalFootprint={
  id:'Test:2pin',boundsMm:[-5,-3,5,3],anchorPad:'1',
  graphics:[],models:[],
  pads:[-2,2].map((x,i)=>({
    number:String(i+1),kind:'thru_hole',shape:'circle',
    atMm:[x,0] as [number,number],rotationDeg:0,
    sizeMm:[1.8,1.8] as [number,number],drillMm:[.8,.8] as [number,number],
    layers:['*.Cu'],
  })),
};
function rayHits(x:number,z:number,underside=false):number{
  const mesh=new THREE.Mesh(
    new THREE.ShapeGeometry(footprintSelectionShape(footprint)),
    new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),
  );
  mesh.rotation.x=-Math.PI/2;
  mesh.updateMatrixWorld(true);
  const origin=new THREE.Vector3(x,underside?-10:10,z);
  const direction=new THREE.Vector3(0,underside?1:-1,0);
  const hits=new THREE.Raycaster(origin,direction).intersectObject(mesh);
  mesh.geometry.dispose();
  mesh.material.dispose();
  return hits.length;
}
describe('footprint picker physical pad passthrough',()=>{
  it('allows footprint-body picking away from drilled pads',()=>{
    expect(rayHits(0,0)).toBeGreaterThan(0);
    expect(rayHits(0,0,true)).toBeGreaterThan(0);
  });
  it('never claims hits over KiCad electrical pin locations',()=>{
    for(const x of [-2,2]){
      expect(rayHits(x,0)).toBe(0);
      expect(rayHits(x,0,true)).toBe(0);
    }
  });
  it('never claims hits beyond the footprint body',()=>{
    expect(rayHits(8,0)).toBe(0);
  });
});
