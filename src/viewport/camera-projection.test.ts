import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {convertCameraProjection,resizeOrthographicCamera} from './camera-projection';

describe('CAD camera projection',()=>{
  const target=new THREE.Vector3(4,0,-6);
  function perspective(){
    const camera=new THREE.PerspectiveCamera(45,16/9,.1,1000);
    camera.position.set(42,72,55);
    camera.lookAt(target);
    return camera;
  }
  it('matches visible scale at the pan target when entering orthographic mode',()=>{
    const source=perspective();
    const ortho=convertCameraProjection(source,target,16/9,'orthographic') as
      THREE.OrthographicCamera;
    expect(ortho).toBeInstanceOf(THREE.OrthographicCamera);
    const distance=source.position.distanceTo(target);
    const half=distance*Math.tan(THREE.MathUtils.degToRad(source.fov)/2);
    expect(ortho.top).toBeCloseTo(half,5);
    expect(ortho.bottom).toBeCloseTo(-half,5);
    expect(ortho.position.distanceTo(source.position)).toBeLessThan(1e-6);
    expect(ortho.getWorldDirection(new THREE.Vector3()).distanceTo(
      source.getWorldDirection(new THREE.Vector3()))).toBeLessThan(1e-6);
    expect(ortho.right/-ortho.left).toBeCloseTo(1,6);
  });
  it('retains apparent scale after orthographic zoom and returning to perspective',()=>{
    const orthographic=convertCameraProjection(perspective(),target,16/9,
      'orthographic') as THREE.OrthographicCamera;
    orthographic.zoom=2;
    orthographic.updateProjectionMatrix();
    const restored=convertCameraProjection(orthographic,target,16/9,
      'perspective') as THREE.PerspectiveCamera;
    const apparentHalf=restored.position.distanceTo(target)*
      Math.tan(THREE.MathUtils.degToRad(restored.fov)*.5);
    expect(apparentHalf).toBeCloseTo(orthographic.top/orthographic.zoom,5);
    expect(restored.getWorldDirection(new THREE.Vector3()).distanceTo(
      orthographic.getWorldDirection(new THREE.Vector3()))).toBeLessThan(1e-6);
  });
  it('keeps the vertical orthographic framing unchanged on viewport resize',()=>{
    const camera=convertCameraProjection(perspective(),target,16/9,
      'orthographic') as THREE.OrthographicCamera;
    const previousHeight=camera.top-camera.bottom;
    resizeOrthographicCamera(camera,4/3);
    expect(camera.top-camera.bottom).toBeCloseTo(previousHeight,7);
    expect(camera.right).toBeCloseTo(camera.top*4/3,7);
    expect(camera.left).toBeCloseTo(-camera.right,7);
  });
});
