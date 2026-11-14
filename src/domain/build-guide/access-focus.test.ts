import {describe, expect, it} from 'vitest';
import {segmentEnvelopeRange} from '../../wiring/engine/collisions';
import {findAccessCameraPosition} from './access-focus';

describe('Access Review camera', () => {
  it('looks straight at an unobstructed finding on the solder side', () => {
    const camera = findAccessCameraPosition([8,-2,3], 'solder', [])!;
    expect(camera[0]).toBeCloseTo(8);
    expect(camera[1]).toBeLessThan(-2);
    expect(camera[2]).toBeCloseTo(3);
  });

  it('finds a clear line around a component covering the straight view', () => {
    const blocker = {componentId:'U1', min:[-6,5,-6] as [number,number,number],
      max:[6,50,6] as [number,number,number]};
    const camera = findAccessCameraPosition([0,0,0], 'component', [blocker])!;
    expect(camera).toBeDefined();
    expect(segmentEnvelopeRange(camera,[0,0,0],blocker,0.75)).toBeNull();
  });

  it('does not place the camera through an unrelated body enclosing the focus', () => {
    expect(findAccessCameraPosition([0,0,0], 'component', [
      {componentId:'U1', min:[-2,-2,-2], max:[2,2,2]},
    ])).toBeUndefined();
  });

  it('keeps the lens outside the component when the finding points inside it', () => {
    const body = {componentId:'U1', min:[-3,-3,-3] as [number,number,number],
      max:[3,40,3] as [number,number,number]};
    const camera = findAccessCameraPosition([0,0,0], 'component', [body], new Set(['U1']))!;
    expect(camera).toBeDefined();
    expect(segmentEnvelopeRange(camera,[0,0,0],body,0.75)?.[0]).toBeGreaterThan(0);
  });
});
