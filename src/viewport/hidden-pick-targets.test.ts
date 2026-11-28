import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {footprintBodyRaycast} from './footprint-picking';

/**
 * Invisible pick proxies (wire segments, wire vertices, board holes and
 * footprint bodies) are hidden with `visible={false}` so the renderer skips
 * them. That is only safe while three.js keeps raycasting hidden objects.
 */
function rayDown(x:number,z:number):THREE.Raycaster {
  return new THREE.Raycaster(new THREE.Vector3(x,10,z),new THREE.Vector3(0,-1,0));
}

describe('hidden pick proxies remain pickable',()=>{
  it('raycasts a hidden mesh and a hidden child of a scene',()=>{
    const scene=new THREE.Scene();
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshBasicMaterial());
    mesh.visible=false;
    scene.add(mesh);
    scene.updateMatrixWorld();
    expect(rayDown(0,0).intersectObject(scene,true)).toHaveLength(2);
  });

  it('reports the instance of a hidden instanced hole target',()=>{
    const holes=new THREE.InstancedMesh(new THREE.CylinderGeometry(.6,.6,.2,12),
      new THREE.MeshBasicMaterial(),2);
    holes.setMatrixAt(0,new THREE.Matrix4().makeTranslation(0,0,0));
    holes.setMatrixAt(1,new THREE.Matrix4().makeTranslation(2.54,0,0));
    holes.computeBoundingSphere();
    holes.visible=false;
    holes.updateMatrixWorld();
    const hits=rayDown(2.54,0).intersectObject(holes);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].instanceId).toBe(1);
  });

  it('keeps footprint-body pad filtering on a hidden pick plane',()=>{
    const footprint={pads:[{number:'1',kind:'thru_hole' as const,shape:'circle' as const,
      atMm:[0,0] as [number,number],rotationDeg:0,sizeMm:[1.6,1.6] as [number,number],
      drillMm:[0.8,0.8] as [number,number],layers:['*.Cu']}]};
    const plane=new THREE.Mesh(new THREE.PlaneGeometry(10,10),new THREE.MeshBasicMaterial());
    plane.rotation.x=-Math.PI/2;
    plane.visible=false;
    plane.raycast=footprintBodyRaycast(footprint,0,0);
    plane.updateMatrixWorld();
    expect(rayDown(3,3).intersectObject(plane)).toHaveLength(1);
    expect(rayDown(0,0).intersectObject(plane)).toHaveLength(0);
  });
});
