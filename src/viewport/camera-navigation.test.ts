import {describe,expect,it} from 'vitest';
import {MOUSE} from 'three';
import {cameraMouseButtons,CAMERA_ORBIT} from './camera-navigation';

describe('CAD camera input regression',()=>{
  it('keeps middle-drag orbit and right-drag pan for a mouse',()=>{
    expect(cameraMouseButtons('mouse')).toEqual({
      LEFT:-1,MIDDLE:MOUSE.ROTATE,RIGHT:MOUSE.PAN,
    });
  });
  it('preserves mouse middle/right buttons even in detected trackpad mode',()=>{
    expect(cameraMouseButtons('trackpad')).toEqual({
      LEFT:MOUSE.ROTATE,MIDDLE:MOUSE.ROTATE,RIGHT:MOUSE.PAN,
    });
  });
  it('has no drift and permits looking from above and below',()=>{
    expect(CAMERA_ORBIT.enableDamping).toBe(false);
    expect(CAMERA_ORBIT.minPolarAngle).toBe(0);
    expect(CAMERA_ORBIT.maxPolarAngle).toBe(Math.PI);
    expect(CAMERA_ORBIT.minAzimuthAngle).toBe(-Infinity);
    expect(CAMERA_ORBIT.maxAzimuthAngle).toBe(Infinity);
  });
});
