import {describe,it,expect} from 'vitest';
import {projectStripBoundary} from './wire-strip-preview';

describe('Shift+Strip plane preview',()=>{
  it('projects an off-centre pointer onto the wire centreline',()=>{
    expect(projectStripBoundary([0,0,0],[10,0,0],[3,1.4,-.5]))
      .toEqual([3,0,0]);
  });
  it('uses an unsnapped distance for sub-grid stripping boundaries',()=>{
    expect(projectStripBoundary([0,0,0],[10,0,0],[3.71,0,0]))
      .toEqual([3.71,0,0]);
  });
  it('clamps the indicator to the physical wire segment',()=>{
    expect(projectStripBoundary([0,0,0],[10,0,0],[-5,0,0]))
      .toEqual([0,0,0]);
    expect(projectStripBoundary([0,0,0],[10,0,0],[25,0,0]))
      .toEqual([10,0,0]);
  });
  it('works on vertical wire sections',()=>{
    expect(projectStripBoundary([2,-3,5],[2,4,5],[8,2,9]))
      .toEqual([2,2,5]);
  });
  it('skips degenerate zero-length sections',()=>{
    expect(projectStripBoundary([1,2,3],[1,2,3],[1,2,3])).toBeNull();
  });
});
