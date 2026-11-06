import { describe, expect, it } from 'vitest';
import {
  normalizedQuarterTurn, normalizeYawDegrees, shortestAngleDelta,
  angleFromScreenPointer, angleFromProjectedRingPointer, snapYawQuarterTurn,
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
  it('never produces a free angle when dragging the rotation ball',()=>{
    const samples=[0,8,22,44,45,66,88,89,90,120,134,135,179,180,
      210,224,225,269,270,300,314,315,344,359,360,361];
    const expected:[0|1|2|3,...(0|1|2|3)[]]=[
      0,0,0,0,1,1,1,1,1,1,1,2,2,2,2,2,3,3,3,3,3,0,0,0,0,0,
    ];
    expect(samples.map(snapYawQuarterTurn)).toEqual(expected);
    for(const raw of Array.from({length:721},(_,index)=>index-360)) {
      const turn=snapYawQuarterTurn(raw);
      expect([0,1,2,3]).toContain(turn);
      expect((turn*90)%90).toBe(0);
    }
  });
  it('switches at 45° boundaries, with correct negative and 0/360 wrap',()=>{
    expect(snapYawQuarterTurn(44.99)).toBe(0);
    expect(snapYawQuarterTurn(45)).toBe(1);
    expect(snapYawQuarterTurn(134.99)).toBe(1);
    expect(snapYawQuarterTurn(135)).toBe(2);
    expect(snapYawQuarterTurn(224.99)).toBe(2);
    expect(snapYawQuarterTurn(225)).toBe(3);
    expect(snapYawQuarterTurn(314.99)).toBe(3);
    expect(snapYawQuarterTurn(315)).toBe(0);
    expect(snapYawQuarterTurn(359.9)).toBe(0);
    expect(snapYawQuarterTurn(-45.01)).toBe(3);
    expect(snapYawQuarterTurn(-45)).toBe(0);
    expect(snapYawQuarterTurn(-135)).toBe(3);
    expect(snapYawQuarterTurn(450)).toBe(1);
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
