import {describe,expect,it} from 'vitest';
import {verticalBillboardYaw} from './flip-orientation';

describe('camera-facing vertical flip marker',()=>{
  it('faces the camera at each cardinal azimuth',()=>{
    expect(verticalBillboardYaw(0,10,0,0)).toBeCloseTo(0);
    expect(verticalBillboardYaw(10,0,0,0)).toBeCloseTo(Math.PI/2);
    expect(Math.abs(verticalBillboardYaw(0,-10,0,0))).toBeCloseTo(Math.PI);
    expect(verticalBillboardYaw(-10,0,0,0)).toBeCloseTo(-Math.PI/2);
  });
  it('measures the direction from the actual marker, not the origin',()=>{
    expect(verticalBillboardYaw(7,2,2,2)).toBeCloseTo(Math.PI/2);
  });
  it('holds a valid prior yaw when camera is directly overhead',()=>{
    expect(verticalBillboardYaw(2,-1,2,-1,1.25)).toBe(1.25);
  });
});
