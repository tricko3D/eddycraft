import {describe,expect,it} from 'vitest';
import {cameraGridY,cameraUpY,reflectCameraHeight,toggleCameraViewSide}
  from './camera-view-side';

describe('view-only board normal toggle',()=>{
  it('inverts and restores the camera up pole without changing board geometry',()=>{
    expect(cameraUpY('component')).toBe(1);
    expect(cameraUpY('solder')).toBe(-1);
    expect(toggleCameraViewSide('component')).toBe('solder');
    expect(toggleCameraViewSide(toggleCameraViewSide('component'))).toBe('component');
  });
  it('puts the reference grid on the opposite side of the board',()=>{
    expect(cameraGridY('component')).toBeLessThan(0);
    expect(cameraGridY('solder')).toBeGreaterThan(0);
  });
  it('reflects the camera across its actual pan target rather than world origin',()=>{
    const initialY=73,targetY=12;
    const switched=reflectCameraHeight(initialY,targetY);
    expect(switched).toBe(-49);
    expect(reflectCameraHeight(switched,targetY)).toBe(initialY);
    expect(reflectCameraHeight(-83,0)).toBe(83);
  });
});
