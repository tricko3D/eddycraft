import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {guideSolderTargetVisible,guidePanPose} from './guide-camera-pan';

describe('Build Guide solder camera conditional pan',()=>{
  const below=new THREE.PerspectiveCamera(45,16/9,.01,1000);
  below.position.set(0,-25,15);
  below.lookAt(0,-1.66,0);
  below.updateMatrixWorld();
  const target:[number,number,number]=[0,-1.66,0];

  it('detects a solder pad already visible from the underside',()=>{
    expect(guideSolderTargetVisible(below,target,-1)).toBe(true);
  });
  it('rejects a pad projected through the wrong board face',()=>{
    expect(guideSolderTargetVisible(below,target,1)).toBe(false);
  });
  it('rejects a solder pad outside the current viewport',()=>{
    expect(guideSolderTargetVisible(below,[150,-1.66,0],-1)).toBe(false);
  });
  it('supports an orthographic camera and a flipped solder side',()=>{
    const ortho=new THREE.OrthographicCamera(-10,10,6,-6,.01,1000);
    ortho.position.set(0,25,15);
    ortho.lookAt(0,1.66,0);
    ortho.updateMatrixWorld();
    expect(guideSolderTargetVisible(ortho,[0,1.66,0],1)).toBe(true);
    expect(guideSolderTargetVisible(ortho,[0,1.66,0],-1)).toBe(false);
  });
  it('translates the camera and orbit point equally, preserving orbit and zoom',()=>{
    const origin=new THREE.Vector3(2,4,9),pivot=new THREE.Vector3(2,1,2);
    const destination=new THREE.Vector3(7,1,-3);
    const half=guidePanPose(origin,pivot,destination,.5);
    expect(half.target.toArray()).toEqual([4.5,1,-.5]);
    expect(half.camera.toArray()).toEqual([4.5,4,6.5]);
    expect(half.camera.clone().sub(half.target).toArray()).toEqual(
      origin.clone().sub(pivot).toArray());
    expect(guidePanPose(origin,pivot,destination,1).target.toArray()).toEqual(
      destination.toArray());
  });
});
