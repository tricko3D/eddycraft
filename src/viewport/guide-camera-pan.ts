import * as THREE from 'three';

/** A pad projected through the opaque board is not visible from the correct
 * working face. Check both frustum coordinates and physical face orientation. */
export function guideSolderTargetVisible(
  camera:THREE.Camera,point:readonly [number,number,number],normalY:-1|1,
):boolean {
  camera.updateMatrixWorld();
  const projected=new THREE.Vector3(...point).project(camera);
  return Number.isFinite(projected.x)&&Number.isFinite(projected.y)&&
    Number.isFinite(projected.z)&&
    Math.abs(projected.x)<=0.98&&Math.abs(projected.y)<=0.98&&
    projected.z>=-1&&projected.z<=1&&
    (camera.position.y-point[1])*normalY>0.10;
}

/** Pan at unchanged zoom: move the camera and orbit target by equal offsets. */
export function guidePanPose(
  cameraStart:THREE.Vector3,orbitStart:THREE.Vector3,
  destination:THREE.Vector3,progress:number,
) {
  const t=THREE.MathUtils.clamp(progress,0,1);
  const eased=t*t*(3-2*t);
  const offset=destination.clone().sub(orbitStart).multiplyScalar(eased);
  return {camera:cameraStart.clone().add(offset),
    target:orbitStart.clone().add(offset)};
}
