import {describe,expect,it} from 'vitest';
import {contextActions,type ActionContext} from './context-actions';
const base:ActionContext={mode:'idle',selection:'none',placed:false,locked:false,movable:false,linked:true};
const ids=(extra:Partial<ActionContext>)=>contextActions({...base,...extra}).map(a=>a.id);
describe('contextual actions',()=>{
  it('offers wiring and Place All for no selection',()=>expect(ids({})).toEqual(['wire','place-all']));
  it('does not offer Link or Unlink KiCad',()=>{
    expect(ids({selection:'assembly'})).toEqual(['rename-assembly','new','open']);
  });
  it('does not partially move groups containing a locked or unplaced member',()=>{
    expect(ids({selection:'components',movable:false})).toEqual([]);
    expect(ids({selection:'components',movable:true})).toContain('move-component');
  });
  it('uses selection as a ready wire start',()=>{
    expect(ids({selection:'wire'})).toContain('wire');
    expect(ids({selection:'hole'})).toContain('wire');
  });
  it('exposes only completion during an active edit session',()=>{
    expect(ids({mode:'wire-edit',selection:'wire'})).toEqual(['accept-edit','discard-edit']);
  });
});
