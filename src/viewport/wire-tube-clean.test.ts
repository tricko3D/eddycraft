import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import type {WirePath} from '../domain/document';
import {buildCleanWireTube} from './wire-tube-clean';

function wire(construction:'insulated'|'bareWire'='insulated'):WirePath{
  return {id:'end-test',diameterMm:1,construction,
    start:{boardId:'a',hole:{column:0,row:0},face:'bottom'},
    end:{kind:'open'},points:[[0,0,0],[12,0,0]]};
}
describe('clean cut wire sleeves',()=>{
  it('shows distinct copper core and flat cut insulation faces',()=>{
    const document=wire();
    const before=JSON.stringify(document);
    const parts=buildCleanWireTube(document,{primary:'#ff0000',secondary:'#0000ff'});
    expect(parts[0]?.geometry).toBeInstanceOf(THREE.TubeGeometry);
    const sleeves=parts.filter(p=>!p.metal);
    expect(sleeves.some(p=>p.geometry instanceof THREE.TubeGeometry)).toBe(true);
    expect(sleeves.filter(p=>p.geometry instanceof THREE.RingGeometry)).toHaveLength(2);
    // A collar is a flat face perpendicular to the core, not a shrinking tube ring.
    const collar=sleeves.find(p=>p.geometry instanceof THREE.RingGeometry)?.geometry;
    expect(collar?.getAttribute('position').count).toBeGreaterThan(0);
    expect(JSON.stringify(document)).toBe(before);
    for(const part of parts)part.geometry.dispose();
  });
  it('omits insulation completely for bare-wire construction',()=>{
    const parts=buildCleanWireTube(wire('bareWire'),{primary:'#ff0000'});
    expect(parts.every(p=>p.metal)).toBe(true);
    for(const part of parts)part.geometry.dispose();
  });
});
