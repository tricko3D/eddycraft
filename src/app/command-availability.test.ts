import {describe,expect,it} from 'vitest';
import {commandAvailable,type CommandContext} from './command-availability';

const base:CommandContext={
  history:0,future:0,selectedWireId:null,activeWireId:null,
  selectedComponentId:null,placedComponent:false,hasMissingFootprints:false,
};
describe('contextual CAD commands',()=>{
  it('hides unavailable and redundant actions entirely',()=>{
    for(const command of ['place-component','rotate-component','move-component',
      'unplace-component','view-3d-model','delete-wire','finish-wire',
      'export-glb','measure']) {
      expect(commandAvailable(command,base),command).toBe(false);
    }
    expect(commandAvailable('select',base)).toBe(true);
    expect(commandAvailable('wire',base)).toBe(true);
  });
  it('reveals Move/Unplace only after a physically placed part is selected',()=>{
    const context={...base,selectedComponentId:'U1',placedComponent:true};
    expect(commandAvailable('move-component',context)).toBe(true);
    expect(commandAvailable('unplace-component',context)).toBe(true);
    expect(commandAvailable('view-3d-model',context)).toBe(true);
    expect(commandAvailable('delete-wire',context)).toBe(false);
  });
  it('hides Move and Unplace for a locked part without hiding model inspection',()=>{
    const locked={...base,selectedComponentId:'U1',placedComponent:true,
      lockedPlacement:true};
    expect(commandAvailable('move-component',locked)).toBe(false);
    expect(commandAvailable('unplace-component',locked)).toBe(false);
    expect(commandAvailable('view-3d-model',locked)).toBe(true);
  });
  it('hides wire mutations when another mode owns the transaction',()=>{
    const duringMove={...base,editorMode:'component-move' as const,history:2,
      selectedWireId:'wire',activeWireId:'wire'};
    expect(commandAvailable('delete-wire',duringMove)).toBe(false);
    expect(commandAvailable('finish-wire',duringMove)).toBe(false);
    expect(commandAvailable('undo',duringMove)).toBe(true);
  });
  it('does not offer history controls while a pointer drag is active',()=>{
    expect(commandAvailable('undo',{...base,history:2,dragging:true})).toBe(false);
    expect(commandAvailable('finish-wire',{...base,activeWireId:'live',dragging:true})).toBe(false);
    expect(commandAvailable('redo',{...base,future:2,dragging:true})).toBe(false);
    expect(commandAvailable('undo',{...base,history:2,dragging:false})).toBe(true);
  });
  it('shows wire actions only for a wire and footer actions when applicable',()=>{
    expect(commandAvailable('delete-wire',{...base,selectedWireId:'wire'})).toBe(true);
    expect(commandAvailable('finish-wire',{...base,activeWireId:'wire'})).toBe(true);
    expect(commandAvailable('undo',{...base,history:1})).toBe(true);
    expect(commandAvailable('redo',{...base,future:1})).toBe(true);
    expect(commandAvailable('resolve-footprints',{...base,hasMissingFootprints:true})).toBe(true);
  });
});
