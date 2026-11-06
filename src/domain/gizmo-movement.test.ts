import { describe, expect, it } from 'vitest';
import {
  normalizedQuarterTurn, normalizeYawDegrees, shortestAngleDelta,
  angleFromScreenPointer, angleFromProjectedRingPointer, snapYawDegrees,
  projectedAxisOffsetMm, projectedAxisSteps,
} from './gizmo-movement';

describe('3D component gizmo movement', () => {
  it('snaps both signed axis directions to whole board pitches', () => {
    expect(projectedAxisSteps([23, 0], [12, 0])).toBe(2);
    expect(projectedAxisSteps([-13, 0], [12, 0])).toBe(-1);
    expect(projectedAxisSteps([0, 26], [0, 10])).toBe(3);
    expect(projectedAxisSteps([0, -26], [0, 10])).toBe(-3);
  });
  it('ignores perpendicular motion on a single axis', () => {
    expect(projectedAxisSteps([0, 120], [12, 0])).toBe(0);
    expect(projectedAxisSteps([70, 0], [0, 12])).toBe(0);
  });
  it('handles angled camera projections without shifting the other axis', () => {
    expect(projectedAxisSteps([8, 8], [8, 8])).toBe(1);
    expect(projectedAxisSteps([-16, -16], [8, 8])).toBe(-2);
    expect(projectedAxisSteps([8, -8], [8, 8])).toBe(0);
  });
  it('rejects degenerate edge-on or invalid camera projections', () => {
    expect(projectedAxisSteps([10, 10], [0, 0])).toBeNull();
    expect(projectedAxisSteps([10, 10], [1, 1])).toBeNull();
    expect(projectedAxisSteps([10, 10], [Number.NaN, 8])).toBeNull();
  });
  it('measures touchpad pointer rotation in screen space even with a side-on camera',()=>{
    const cx=340,cy=260;
    const right=angleFromScreenPointer(380,260,cx,cy);
    const bottom=angleFromScreenPointer(340,300,cx,cy);
    const left=angleFromScreenPointer(300,260,cx,cy);
    const top=angleFromScreenPointer(340,220,cx,cy);
    expect(right).toBeCloseTo(0);
    expect(bottom).toBeCloseTo(Math.PI/2);
    expect(left).toBeCloseTo(Math.PI);
    expect(top).toBeCloseTo(-Math.PI/2);
    expect(shortestAngleDelta(top!,left!)).toBeCloseTo(Math.PI/2);
    expect(angleFromScreenPointer(340,260,cx,cy)).toBeNull();
    expect(angleFromScreenPointer(Number.NaN,270,cx,cy)).toBeNull();
  });
  it('tracks smooth Y rotation and keeps the ball moving over the -π boundary',()=>{
    expect(normalizeYawDegrees(370)).toBeCloseTo(10);
    expect(normalizeYawDegrees(-15)).toBeCloseTo(345);
    expect(shortestAngleDelta(-Math.PI+0.1,Math.PI-0.1)).toBeCloseTo(0.2);
    expect(shortestAngleDelta(Math.PI-0.1,-Math.PI+0.1)).toBeCloseTo(-0.2);
    expect(shortestAngleDelta(1.4,0.8)).toBeCloseTo(0.6);
  });
  it('inverts an obliquely projected 3D ring into real 90-degree Y turns',()=>{
    const center:[number,number]=[320,260];
    // View from an oblique angle: the world Z axis leans and is foreshortened.
    // On screen the east-to-north quarter turn appears to be only 26.6 degrees.
    const screenX:[number,number]=[100,0];
    const screenZ:[number,number]=[40,20];
    const angle=(dx:number,dy:number)=>
      angleFromProjectedRingPointer(center[0]+dx,center[1]+dy,
        center[0],center[1],screenX,screenZ);
    expect(angle(100,0)).toBeCloseTo(0);
    expect(angle(40,20)).toBeCloseTo(Math.PI/2);
    expect(angle(-100,0)).toBeCloseTo(Math.PI);
    expect(angle(-40,-20)).toBeCloseTo(-Math.PI/2);
    expect(angle(140,20)).toBeCloseTo(Math.PI/4);
    const screenBearing=angleFromScreenPointer(360,280,...center);
    expect(screenBearing).not.toBeCloseTo(Math.PI/2);
    // Ring nearly edge-on: safely falls back instead of computing NaNs.
    expect(angleFromProjectedRingPointer(330,260,...center,
      [100,0],[100,0.01])).toBeNull();
  });
  it('magnetically snaps within 15 degrees of each cardinal yaw',()=>{
    for (const yaw of [0,90,180,270]) {
      expect(snapYawDegrees(yaw+13).angle).toBe(yaw);
      expect(snapYawDegrees(yaw-13).angle).toBe(yaw);
      expect(snapYawDegrees(yaw+13).stop).toBe(yaw);
    }
    expect(snapYawDegrees(357).angle).toBe(0);
    expect(snapYawDegrees(353).angle).toBe(0);
    expect(snapYawDegrees(366).angle).toBe(0);
  });
  it('preserves free rotation between cardinal stops',()=>{
    expect(snapYawDegrees(28).angle).toBe(28);
    expect(snapYawDegrees(44).angle).toBe(44);
    expect(snapYawDegrees(67).angle).toBe(67);
    expect(snapYawDegrees(110).angle).toBe(110);
    expect(snapYawDegrees(28).stop).toBeNull();
  });
  it('holds the last snap until movement passes the wider release threshold',()=>{
    const entered=snapYawDegrees(86);
    expect(entered).toEqual({angle:90,stop:90});
    const slightMove=snapYawDegrees(101,entered.stop);
    expect(slightMove).toEqual({angle:90,stop:90});
    const released=snapYawDegrees(114,slightMove.stop);
    expect(released).toEqual({angle:114,stop:null});
    expect(snapYawDegrees(84,released.stop)).toEqual({angle:90,stop:90});
  });
  it('handles the 360-to-zero wrap without a snapping discontinuity',()=>{
    const entered=snapYawDegrees(355);
    expect(entered).toEqual({angle:0,stop:0});
    expect(snapYawDegrees(5,entered.stop)).toEqual({angle:0,stop:0});
    expect(snapYawDegrees(335,entered.stop)).toEqual({angle:335,stop:null});
  });
  it('wraps positive and negative Y rotations into quarter turns', () => {
    expect(normalizedQuarterTurn(0)).toBe(0);
    expect(normalizedQuarterTurn(5)).toBe(1);
    expect(normalizedQuarterTurn(-1)).toBe(3);
    expect(normalizedQuarterTurn(-6)).toBe(2);
  });
  it('projects continuous movement without forcing whole-hole steps',()=>{
    expect(projectedAxisOffsetMm([6,0],[12,0],2.54)).toBeCloseTo(1.27);
    expect(projectedAxisOffsetMm([-12,0],[12,0],2.54)).toBeCloseTo(-2.54);
    expect(projectedAxisOffsetMm([0,12],[12,0],2.54)).toBeCloseTo(0);
    expect(projectedAxisOffsetMm([10,0],[0,0],2.54)).toBeNull();
  });
});
