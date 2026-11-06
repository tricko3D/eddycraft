import { describe, expect, it } from 'vitest';
import {
  normalizedQuarterTurn, normalizeYawDegrees, shortestAngleDelta,
  angleFromScreenPointer,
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
