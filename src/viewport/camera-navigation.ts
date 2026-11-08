import {MOUSE} from 'three';
import type {NavigationInput} from '../app/navigation-input';

/**
 * Keep the established CAD mouse controls even if native device detection
 * chooses Trackpad on a Mac with a plugged-in mouse. A real trackpad can
 * additionally orbit with a primary drag, but never steals middle/right.
 */
export function cameraMouseButtons(input:NavigationInput) {
  return {
    LEFT:input==='mouse'?(-1 as MOUSE):MOUSE.ROTATE,
    MIDDLE:MOUSE.ROTATE,
    RIGHT:MOUSE.PAN,
  };
}

/** No inertial/kinetic camera movement: rotation stops at pointer release.
 * OrbitControls allows camera travel from top to underside with these limits,
 * while remaining familiar to users of CAD orbit/pan controls.
 */
export const CAMERA_ORBIT={
  enableDamping:false,
  rotateSpeed:1,
  minPolarAngle:0,
  maxPolarAngle:Math.PI,
  minAzimuthAngle:-Infinity,
  maxAzimuthAngle:Infinity,
} as const;
