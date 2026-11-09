import * as THREE from 'three';

export type CameraProjection='perspective'|'orthographic';
export type CadCamera=THREE.PerspectiveCamera|THREE.OrthographicCamera;
export const PERSPECTIVE_FOV_DEG=45;

/** Match the apparent height of the work plane at the OrbitControls target.
 * Neither changing projection nor resizing changes any design coordinates. */
export function convertCameraProjection(source:CadCamera,target:THREE.Vector3,
  aspect:number,projection:CameraProjection):CadCamera {
  const ratio=Math.max(0.01,aspect);
  const offset=source.position.clone().sub(target);
  const distance=Math.max(0.1,offset.length());
  if(projection==='orthographic'){
    const perspective=source as THREE.PerspectiveCamera;
    const halfHeight=distance*Math.tan(THREE.MathUtils.degToRad(perspective.fov)*0.5)/
      Math.max(0.01,perspective.zoom);
    const converted=new THREE.OrthographicCamera(
      -halfHeight*ratio,halfHeight*ratio,halfHeight,-halfHeight,
      source.near,source.far,
    );
    // R3F normally overwrites orthographic frustum dimensions on resize.
    // Preserve CAD world-units-per-pixel and update only the aspect below.
    (converted as THREE.OrthographicCamera & {manual?:boolean}).manual=true;
    converted.position.copy(source.position);
    converted.up.copy(source.up);
    converted.lookAt(target);
    converted.updateProjectionMatrix();
    return converted;
  }
  const orthographic=source as THREE.OrthographicCamera;
  const halfHeight=(orthographic.top-orthographic.bottom)/
    (2*Math.max(0.01,orthographic.zoom));
  const perspective=new THREE.PerspectiveCamera(
    PERSPECTIVE_FOV_DEG,ratio,source.near,source.far,
  );
  const matchedDistance=Math.max(0.1,halfHeight/
    Math.tan(THREE.MathUtils.degToRad(PERSPECTIVE_FOV_DEG)*0.5));
  perspective.position.copy(target).addScaledVector(offset.normalize(),matchedDistance);
  perspective.up.copy(source.up);
  perspective.lookAt(target);
  perspective.updateProjectionMatrix();
  return perspective;
}

export function resizeOrthographicCamera(camera:THREE.OrthographicCamera,aspect:number):void {
  const halfHeight=(camera.top-camera.bottom)*0.5;
  const halfWidth=halfHeight*Math.max(0.01,aspect);
  camera.left=-halfWidth;
  camera.right=halfWidth;
  camera.updateProjectionMatrix();
}
