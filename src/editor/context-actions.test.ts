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
  it('places the selected component face flip above a separator and Accept/Discard',()=>{
    const actions=contextActions({...base,mode:'component-move',selection:'component',
      placed:true,movable:true,side:'top'});
    expect(actions.map(a=>a.label)).toEqual(['Flip to Solder Side','Accept','Discard']);
    expect(actions[1].separatorBefore).toBe(true);
    expect(contextActions({...base,mode:'component-move',selection:'component',
      placed:true,movable:true,side:'bottom'})[0].label).toBe('Flip to Component Side');
  });
  it('supports homogenous and mixed groups without offering flip on a locked group',()=>{
    expect(ids({mode:'component-move',selection:'components',movable:true,side:'mixed'}))
      .toEqual(['flip-selected','accept-edit','discard-edit']);
    expect(contextActions({...base,mode:'component-move',selection:'components',
      movable:true,side:'mixed'})[0].label).toBe('Flip to Opposite Sides');
    expect(ids({mode:'component-move',selection:'components',movable:false}))
      .toEqual(['accept-edit','discard-edit']);
    expect(ids({mode:'component-move',selection:'component',placed:true,
      locked:true,movable:false})).toEqual(['accept-edit','discard-edit']);
    expect(ids({mode:'component-move',selection:'none'}))
      .toEqual(['accept-edit','discard-edit']);
  });
  it('exposes only completion during an active edit session',()=>{
    expect(ids({mode:'wire-edit',selection:'wire'})).toEqual(['accept-edit','discard-edit']);
  });
});
