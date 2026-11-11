import {describe,it,expect} from 'vitest';
import type {PhysicalWire} from '../model/wire';
import {exposedSegments,toggleExposedSpan,wireVisualSpans} from './stripping';
const wire:PhysicalWire={
 id:'a',diameterMm:.54,
 start:{boardId:'b',hole:{column:0,row:0},face:'bottom'},
 end:{kind:'open'},points:[[0,-2,0],[3,-2,0],[6,-2,0]],
};
describe('partially stripped wire intervals',()=>{
 it('toggles a full segment without changing geometry or its anchors',()=>{
   const exposed=toggleExposedSpan(wire,0);
   expect(exposedSegments(exposed)).toEqual([{segmentIndex:0,startT:0,endT:1}]);
   const restored=toggleExposedSpan(exposed,0);
   expect(exposedSegments(restored)).toEqual([]);
   expect(restored.points).toBe(wire.points);
 });
 it('creates, extends and removes bounded copper intervals',()=>{
   let updated=toggleExposedSpan(wire,1,.2,.7);
   updated=toggleExposedSpan(updated,1,.6,.9);
   expect(exposedSegments(updated)).toEqual([
     {segmentIndex:1,startT:.2,endT:.9},
   ]);
   updated=toggleExposedSpan(updated,1,.4,.6);
   expect(exposedSegments(updated)).toEqual([
     {segmentIndex:1,startT:.2,endT:.4},
     {segmentIndex:1,startT:.6,endT:.9},
   ]);
 });
 it('can restore insulation on one segment of a legacy bare conductor',()=>{
   const bare={...wire,construction:'bareWire' as const};
   const changed=toggleExposedSpan(bare,1);
   expect(exposedSegments(changed)).toEqual([
     {segmentIndex:0,startT:0,endT:1},
   ]);
 });
 it('rejects invalid or out-of-range spans',()=>{
   expect(toggleExposedSpan(wire,4)).toBe(wire);
   expect(toggleExposedSpan(wire,0,0,0)).toBe(wire);
 });
  it('renders bare copper only within exposed subsegment boundaries',()=>{
    const partly=toggleExposedSpan(wire,0,.2,.6);
    const pieces=wireVisualSpans(partly).filter(s=>s.segmentIndex===0);
    expect(pieces.map(s=>s.exposed)).toEqual([false,true,false]);
    expect(pieces[0].start[0]).toBe(0);
    expect(pieces[0].end[0]).toBeCloseTo(.6);
    expect(pieces[1].start[0]).toBeCloseTo(.6);
    expect(pieces[1].end[0]).toBeCloseTo(1.8);
    expect(pieces[2].start[0]).toBeCloseTo(1.8);
    expect(pieces[2].end[0]).toBe(3);
  });

});
