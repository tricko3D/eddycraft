import {describe,it,expect} from 'vitest';
import * as THREE from 'three';
import type {WirePath} from '../domain/document';
import {buildWireTubeGeometry,roundedWireCurve} from './wire-tube';

function sampleWire(points:WirePath['points'],construction:'insulated'|'bareWire'='insulated'):WirePath{
  return {
    id:'tube-test',points,diameterMm:.9,construction,
    start:{boardId:'main',hole:{column:0,row:0},face:'bottom'},
    end:{kind:'open'},
  };
}

describe('continuous physical wire tube',()=>{
  it('rounds internal corners without changing the saved endpoints',()=>{
    const curve=roundedWireCurve([[0,0,0],[12,0,0],[12,0,14]]);
    expect(curve.getPointAt(0).distanceTo(new THREE.Vector3(0,0,0))).toBeLessThan(1e-6);
    expect(curve.getPointAt(1).distanceTo(new THREE.Vector3(12,0,14))).toBeLessThan(1e-6);
    expect(curve.curves.some(part=>part instanceof THREE.QuadraticBezierCurve3)).toBe(true);
  });

  it('builds a single finite indexed mesh across a bend',()=>{
    const geometry=buildWireTubeGeometry(
      sampleWire([[0,0,0],[12,0,0],[12,0,14]]),
      {primary:'#ff0000',secondary:'#0000ff'});
    expect(geometry).not.toBeNull();
    if(!geometry)return;
    expect(geometry.index).not.toBeNull();
    expect(geometry.getAttribute('position').count).toBeGreaterThan(100);
    expect(geometry.getAttribute('color').count).toBe(geometry.getAttribute('position').count);
    const positions=geometry.getAttribute('position').array;
    for(const coordinate of positions)expect(Number.isFinite(coordinate)).toBe(true);
    geometry.dispose();
  });

  it('shows both insulation colours across the left and right halves',()=>{
    const geometry=buildWireTubeGeometry(sampleWire([[0,0,0],[12,0,0]]),
      {primary:'#ff0000',secondary:'#0000ff'});
    if(!geometry)throw new Error('Expected a tube');
    const colours=geometry.getAttribute('color');
    const radialSegments=16,ring=Math.floor((colours.count/(radialSegments+1)-1)/2);
    const sides=new Set<string>();
    for(let j=0;j<=radialSegments;j++){
      const i=ring*(radialSegments+1)+j;
      sides.add([colours.getX(i),colours.getY(i),colours.getZ(i)]
        .map(value=>Math.round(value)).join(','));
    }
    expect(sides).toContain('1,0,0');
    expect(sides).toContain('0,0,1');
    geometry.dispose();
  });

  it('keeps exposed copper distinct from insulation',()=>{
    const geometry=buildWireTubeGeometry(sampleWire([[0,0,0],[12,0,0]]),
      {primary:'#ff0000'});
    if(!geometry)throw new Error('Expected a tube');
    const colors=geometry.getAttribute('color');
    // Auto-stripped wire endpoints are copper, but the centre stays insulated.
    const first=[colors.getX(0),colors.getY(0),colors.getZ(0)];
    const mid=Math.floor((colors.count/17-1)/2)*17;
    const middle=[colors.getX(mid),colors.getY(mid),colors.getZ(mid)];
    expect(first).not.toEqual(middle);
    geometry.dispose();
  });

  it('renders bare-wire construction entirely as metal',()=>{
    const geometry=buildWireTubeGeometry(
      sampleWire([[0,0,0],[12,0,0]],'bareWire'),{primary:'#ff0000',secondary:'#0000ff'});
    if(!geometry)throw new Error('Expected a tube');
    const colors=geometry.getAttribute('color');
    const first=[colors.getX(0),colors.getY(0),colors.getZ(0)];
    const midpoint=Math.floor(colors.count/2);
    expect([colors.getX(midpoint),colors.getY(midpoint),colors.getZ(midpoint)])
      .toEqual(first);
    geometry.dispose();
  });
});
