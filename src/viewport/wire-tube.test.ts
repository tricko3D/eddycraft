import {describe,it,expect} from 'vitest';
import * as THREE from 'three';
import {roundedWireCurve} from './wire-tube';

describe('rounded wire centreline',()=>{
  it('smooths interior corners while preserving exact endpoints',()=>{
    const curve=roundedWireCurve([[0,0,0],[12,0,0],[12,0,14]]);
    expect(curve.getPointAt(0).distanceTo(new THREE.Vector3(0,0,0))).toBeLessThan(1e-6);
    expect(curve.getPointAt(1).distanceTo(new THREE.Vector3(12,0,14))).toBeLessThan(1e-6);
    expect(curve.curves.some(part=>part instanceof THREE.QuadraticBezierCurve3)).toBe(true);
  });
  it('keeps a perfectly straight leg straight',()=>{
    const curve=roundedWireCurve([[0,2,0],[0,0,0]]);
    expect(curve.curves).toHaveLength(1);
    expect(curve.getPointAt(.5).distanceTo(new THREE.Vector3(0,1,0))).toBeLessThan(1e-6);
  });
});
