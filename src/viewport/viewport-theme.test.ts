import {describe,it,expect} from 'vitest';
import {viewportPalette} from './viewport-theme';

describe('3D viewport appearance',()=>{
  it('is neutral charcoal in dark mode, including both grid levels',()=>{
    const palette=viewportPalette(true);
    expect(palette.background).toBe('#2b2927');
    for(const color of [palette.background,palette.gridMajor,palette.gridMinor]){
      const channels=[1,3,5].map(index=>parseInt(color.slice(index,index+2),16));
      expect(Math.max(...channels)-Math.min(...channels)).toBeLessThanOrEqual(10);
      expect(channels[0]).toBeGreaterThanOrEqual(channels[1]);
      expect(channels[1]).toBeGreaterThanOrEqual(channels[2]);
    }
  });
  it('retains the established light workspace palette',()=>{
    expect(viewportPalette(false)).toEqual({
      background:'#f1f3f6',gridMajor:'#d5d9e1',gridMinor:'#e0e4ea',
    });
  });
});
