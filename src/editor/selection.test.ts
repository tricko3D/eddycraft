import {describe,expect,it} from 'vitest';
import {selectTarget,selectionTarget} from './selection';

describe('exclusive editor selection',()=>{
  it('uses a single mutually exclusive target for every selection type',()=>{
    const cases=[
      {kind:'none'} as const,
      {kind:'components',ids:['A']} as const,
      {kind:'components',ids:['B','C','B']} as const,
      {kind:'wire',id:'wire1'} as const,
      {kind:'net',id:'GND'} as const,
      {kind:'hole',hole:{column:2,row:3,boardId:'secondary'}} as const,
      {kind:'board'} as const,
      {kind:'assembly'} as const,
    ];
    for(const target of cases){
      const snapshot=selectTarget(target);
      const resolved=selectionTarget(snapshot);
      expect(resolved.kind).toBe(target.kind);
      const flags=[snapshot.selectedComponentIds.length>0,
        snapshot.selectedWireId!==null,snapshot.selectedNetId!==null,
        snapshot.selectedHole!==null,
        snapshot.boardSelectionActive,snapshot.assemblySelected];
      expect(flags.filter(Boolean)).toHaveLength(target.kind==='none'?0:1);
    }
  });
  it('deduplicates multiselect and exposes a single component ID only for one',()=>{
    expect(selectTarget({kind:'components',ids:['A','A']}).selectedComponentId).toBe('A');
    expect(selectTarget({kind:'components',ids:['A','B']}).selectedComponentId).toBeNull();
    expect(selectionTarget(selectTarget({kind:'components',ids:[]}))).toEqual({kind:'none'});
  });
  it('resolves historical mixed flags predictably without saving a new flag',()=>{
    expect(selectionTarget({
      ...selectTarget({kind:'components',ids:['C']}),
      selectedWireId:'W',boardSelectionActive:true,
    })).toEqual({kind:'components',ids:['C']});
  });
});
