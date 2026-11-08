import {describe,expect,it} from 'vitest';
import {CAD_AXIS_LABELS,worldToCadPosition} from './cad-axis-labels';
describe('CAD axis display translation',()=>{
  it('labels internal Y as CAD Z while preserving physical world coordinates',()=>{
    expect(CAD_AXIS_LABELS).toEqual(['X','Z','Y']);
    expect(worldToCadPosition([10,20,30])).toEqual([10,30,20]);
    expect(worldToCadPosition([10,-2.6,30])).toEqual([10,30,-2.6]);
  });
});
