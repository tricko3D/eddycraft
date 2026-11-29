import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import type {WirePath} from '../domain/document';
import {terminalLeadLayout} from '../wiring/engine/terminal-leads';
import {buildCleanWireTube,mergeWireTubeParts} from './wire-tube-clean';

function wire(points:WirePath['points'],construction:'insulated'|'bareWire'='insulated'):WirePath{
  return {id:'end-test',diameterMm:1,construction,
    start:{boardId:'a',hole:{column:0,row:0},face:'bottom'},
    end:{kind:'open'},points};
}
describe('straight copper downleads and clean insulation stops',()=>{
  it('preserves a flat sleeve termination with copper leading vertically down',()=>{
    const path:WirePath['points']=[[0,-.06,0],[0,2,0],[10,2,0],[10,-.06,0]];
    const doc=wire(path);
    const original=JSON.stringify(doc);
    const layout=terminalLeadLayout(doc);
    expect(layout.startLead).toBe(true);
    expect(layout.endLead).toBe(true);
    expect(layout.insulationStart).toBeGreaterThan(layout.startTrim);
    expect(layout.insulationEnd).toBeLessThan(layout.total-layout.endTrim);
    const parts=buildCleanWireTube(doc,{primary:'#212121'});
    expect(parts.filter(p=>p.metal&&p.geometry instanceof THREE.CylinderGeometry))
      .toHaveLength(2);
    expect(parts.filter(p=>p.metal&&p.geometry instanceof THREE.SphereGeometry))
      .toHaveLength(2);
    const sleeves=parts.filter(p=>!p.metal);
    expect(sleeves.some(p=>p.geometry instanceof THREE.TubeGeometry)).toBe(true);
    expect(sleeves.filter(p=>p.geometry instanceof THREE.RingGeometry)).toHaveLength(2);
    expect(JSON.stringify(doc)).toBe(original);
    parts.forEach(p=>p.geometry.dispose());
  });
  it('makes a pure vertical conductor one straight capped 32-sided post',()=>{
    const parts=buildCleanWireTube(wire([[0,2,0],[0,0,0]]),{primary:'#212121'});
    expect(parts).toHaveLength(1);
    expect(parts[0].geometry).toBeInstanceOf(THREE.CylinderGeometry);
    const position=parts[0].geometry.getAttribute('position');
    expect(position.count).toBeGreaterThan(60);
    for(const n of position.array)expect(Number.isFinite(n)).toBe(true);
    parts.forEach(p=>p.geometry.dispose());
  });
  it('does not create an insulating sheath on bare conductor',()=>{
    const parts=buildCleanWireTube(wire([[0,0,0],[12,0,0]],'bareWire'),{primary:'#212121'});
    expect(parts.every(part=>part.metal)).toBe(true);
    parts.forEach(p=>p.geometry.dispose());
  });
  it('does not add extra materials or a second insulation colour',()=>{
    const parts=buildCleanWireTube(wire([[0,0,0],[12,0,0]]),{primary:'#212121'});
    const sleeve=parts.find(p=>!p.metal&&p.geometry instanceof THREE.TubeGeometry);
    expect(sleeve).toBeDefined();
    const color=sleeve!.geometry.getAttribute('color');
    const sampled=new Set<string>();
    for(let i=0;i<color.count;i++){
      sampled.add([color.getX(i),color.getY(i),color.getZ(i)].map(n=>n.toFixed(4)).join(','));
    }
    expect(sampled.size).toBe(1);
    parts.forEach(p=>p.geometry.dispose());
  });
});

describe('per-finish wire tube merge',()=>{
  const triangles=(geometry:THREE.BufferGeometry)=>
    (geometry.index?.count ?? geometry.getAttribute('position').count)/3;
  it('keeps every vertex, colour and triangle while drawing at most one mesh per finish',()=>{
    const doc=wire([[0,-.06,0],[0,2,0],[10,2,0],[10,-.06,0]]);
    const parts=buildCleanWireTube(doc,{primary:'#212121'});
    const expected=[true,false].map(metal=>{
      const group=parts.filter(part=>part.metal===metal);
      return {metal,
        vertices:group.reduce((sum,part)=>sum+part.geometry.getAttribute('position').count,0),
        triangles:group.reduce((sum,part)=>sum+triangles(part.geometry),0),
        colours:group.flatMap(part=>Array.from(part.geometry.getAttribute('color').array))};
    });
    expect(parts.length).toBeGreaterThan(2);
    const merged=mergeWireTubeParts(parts);
    expect(merged.map(part=>part.metal)).toEqual([true,false]);
    merged.forEach((part,index)=>{
      expect(part.geometry.getAttribute('position').count).toBe(expected[index].vertices);
      expect(triangles(part.geometry)).toBe(expected[index].triangles);
      expect(Array.from(part.geometry.getAttribute('color').array)).toEqual(expected[index].colours);
    });
    merged.forEach(part=>part.geometry.dispose());
  });
  it('leaves a single-part wire untouched',()=>{
    const parts=buildCleanWireTube(wire([[0,2,0],[0,0,0]]),{primary:'#212121'});
    const merged=mergeWireTubeParts(parts);
    expect(merged).toHaveLength(1);
    expect(merged[0].geometry).toBe(parts[0].geometry);
    merged.forEach(part=>part.geometry.dispose());
  });
  it('returns nothing for an empty part list',()=>{
    expect(mergeWireTubeParts([])).toEqual([]);
  });
});
