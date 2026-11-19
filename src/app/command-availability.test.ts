import {describe,expect,it} from 'vitest';
import {commandAvailable,commandContextFromState,commandAllowedInBuildGuide,type CommandContext} from './command-availability';
import {createDocument} from '../domain/document';

const base:CommandContext={
  history:0,future:0,selectedWireId:null,activeWireId:null,
  selectedComponentId:null,placedComponent:false,hasMissingFootprints:false,
};
describe('Build Guide menu and ribbon commands',()=>{
  it('preserves every normal command in the CAD editor',()=>{
    for(const id of ['wire','move-component','select','undo','delete-wire',
      'view-isometric','toggle-grid','save','open','help'])
      expect(commandAllowedInBuildGuide(id,false),id).toBe(true);
  });
  it('allows document access, help, navigation and view settings in Build Guide',()=>{
    for(const id of ['new','open','save','save-as','settings','help','about',
      'view-isometric','view-top','view-bottom','view-front','view-left','view-right',
      'toggle-grid','toggle-browser','toggle-inspector'])
      expect(commandAllowedInBuildGuide(id,true),id).toBe(true);
  });
  it('makes edit commands unavailable while Build Guide owns the viewport',()=>{
    for(const id of ['select','wire','move-component','cut-wire','delete-wire',
      'bridge-wire','select-all-wires','undo','redo','refresh-kicad',
      'unplace-component','place-all','resolve-footprints','finish-wire'])
      expect(commandAllowedInBuildGuide(id,true),id).toBe(false);
    expect(commandAllowedInBuildGuide(undefined,true)).toBe(false);
  });
});

describe('contextual CAD commands',()=>{
  it('makes Move atomic across mixed locked and unplaced selections',()=>{
    const doc=createDocument();
    doc.placements=[
      {componentId:'A',anchorHole:{column:3,row:3},side:'top',rotationQuarterTurns:0},
      {componentId:'B',anchorHole:{column:5,row:3},side:'top',rotationQuarterTurns:0,locked:true},
    ];
    const state={document:doc,history:[],future:[],selectedWireId:null,
      activeWireId:null,selectedComponentId:null,
      selectedComponentIds:['A','B'],editSession:null,placementGesture:null,
      wireHandleDragging:false};
    const mixed=commandContextFromState(state);
    expect(mixed.placedComponent).toBe(true);
    expect(mixed.movableSelection).toBe(false);
    expect(commandAvailable('move-component',mixed)).toBe(true);
    // The command is exposed so it can await a new target, but a mixed
    // locked group is still rejected when actually entering Move.
    // Bulk-unplace is a different command and explicitly removes unlocked parts.
    expect(commandAvailable('unplace-component',mixed)).toBe(true);
    const allPlaced=commandContextFromState({...state,selectedComponentIds:['A']});
    expect(commandAvailable('move-component',allPlaced)).toBe(true);
    const unplaced=commandContextFromState({...state,selectedComponentIds:['A','C']});
    expect(commandAvailable('move-component',unplaced)).toBe(true);
  });

  it('hides unavailable and redundant actions entirely',()=>{
    for(const command of ['place-component','rotate-component',
      'unplace-component','view-3d-model','delete-wire','finish-wire',
      'export-glb','measure']) {
      expect(commandAvailable(command,base),command).toBe(false);
    }
    expect(commandAvailable('select',base)).toBe(true);
    expect(commandAvailable('move-component',base)).toBe(true);
    expect(commandAvailable('wire',base)).toBe(true);
  });
  it('reveals Unplace only after a physically placed part is selected, while Move stays armed',()=>{
    const context={...base,selectedComponentId:'U1',placedComponent:true};
    expect(commandAvailable('move-component',context)).toBe(true);
    expect(commandAvailable('unplace-component',context)).toBe(true);
    expect(commandAvailable('view-3d-model',context)).toBe(true);
    expect(commandAvailable('delete-wire',context)).toBe(false);
  });
  it('keeps pick-first Move visible but hides Unplace for locked parts',()=>{
    const locked={...base,selectedComponentId:'U1',placedComponent:true,
      lockedPlacement:true};
    expect(commandAvailable('move-component',locked)).toBe(true);
    expect(commandAvailable('unplace-component',locked)).toBe(false);
    expect(commandAvailable('view-3d-model',locked)).toBe(true);
  });
  it('hides wire mutations when another mode owns the transaction',()=>{
    const duringMove={...base,editorMode:'component-move' as const,history:2,
      selectedWireId:'wire',activeWireId:'wire'};
    expect(commandAvailable('move-component',duringMove)).toBe(true);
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
    expect(commandAvailable('finish-wire',{...base,activeWireId:'wire',editorMode:'wire-edit'})).toBe(true);
    expect(commandAvailable('undo',{...base,history:1})).toBe(true);
    expect(commandAvailable('redo',{...base,future:1})).toBe(true);
    expect(commandAvailable('resolve-footprints',{...base,hasMissingFootprints:true})).toBe(true);
  });
});
