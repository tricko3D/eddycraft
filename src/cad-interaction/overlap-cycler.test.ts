import {describe,it,expect} from 'vitest';
import {cycleOverlap,selectOverlapIndex} from './overlap-cycler';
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
  it('changes the selected candidate instantly on direct pointer hover',()=>{
    const selected=selectOverlapIndex(state,2);
    expect(selected.index).toBe(2);
    expect(selected.candidates).toBe(state.candidates);
    expect(selectOverlapIndex(selected,2)).toBe(selected);
    expect(selectOverlapIndex(state,-1)).toBe(state);
    expect(selectOverlapIndex(state,3)).toBe(state);
  });
  it('ignores zero delta and leaves project geometry outside the selector',()=>{
    expect(cycleOverlap(state,0)).toBe(state);
    expect(state.index).toBe(0);
  });
});
