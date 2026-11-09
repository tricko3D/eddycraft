import {describe,it,expect} from 'vitest';
import {cycleOverlap} from './overlap-cycler';
describe('ephemeral wheel selection',()=>{
  const state={x:120,y:200,index:0,candidates:[
    {kind:'component' as const,id:'a'},
    {kind:'component' as const,id:'b'},
    {kind:'component' as const,id:'c'},
  ]};
  it('cycles immediately in both directions with wraparound',()=>{
    const next=cycleOverlap(state,100);
    expect(next.index).toBe(1);
    expect(cycleOverlap(next,-30).index).toBe(0);
    expect(cycleOverlap(state,-1).index).toBe(2);
  });
  it('ignores zero delta and leaves project geometry outside the selector',()=>{
    expect(cycleOverlap(state,0)).toBe(state);
    expect(state.index).toBe(0);
  });
});
