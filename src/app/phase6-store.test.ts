import {beforeEach,describe,expect,it} from 'vitest';
import {createDocument, type KiCadImport, type ProjectDocument} from '../domain/document';
import {isDocumentDirty,useEditor} from './store';

const source=(reference='R1'):KiCadImport=>({
  sourcePath:'/local/my-project.kicad_pro',
  schematicPath:'/local/my-project.kicad_sch',
  cliVersion:'10',
  components:[{
    id:'component-uuid',reference,value:'10k',footprint:'Device:R',
    libraryId:'Device:R',sheetPath:'/root',pins:{'1':'GND','2':'VCC'},
  }],
  netCount:2,sheets:[{id:'root',name:'root',svg:'<svg/>',locations:[]}],
  footprints:{},missingFootprints:[],
});
const assembly=():ProjectDocument=>{
  const doc=createDocument();doc.kicad=source();
  return doc;
};

describe('Phase 6 editor transactions',()=>{
  beforeEach(()=>useEditor.getState().setDocument(assembly(),'/saved/test.protocad'));

  it('accepts source changes atomically without resetting history or physical work',()=>{
    const editor=useEditor.getState();
    const original=editor.document;
    const nextSource=source('R9');
    expect(editor.applyKiCadRefresh(nextSource)).toBe(true);
    let state=useEditor.getState();
    expect(state.document.kicad!.components[0].reference).toBe('R9');
    expect(state.document.boardInstances).toBe(original.boardInstances);
    expect(state.document.wires).toBe(original.wires);
    expect(state.history.at(-1)).toBe(original);
    expect(isDocumentDirty(state)).toBe(true);
    state.undo();
    state=useEditor.getState();
    expect(state.document.kicad!.components[0].reference).toBe('R1');
    expect(isDocumentDirty(state)).toBe(false);
    state.redo();
    expect(useEditor.getState().document.kicad!.components[0].reference).toBe('R9');
  });

  it('does not change source or history for a blocked physical conflict',()=>{
    const before=useEditor.getState().document;
    useEditor.getState().setDocument({
      ...before,
      componentBoardAssignments:{'component-uuid':'board-primary'},
    },'/saved/test.protocad');
    const editor=useEditor.getState();
    const original=editor.document;
    const newSource=source('R2');
    newSource.components=[];
    expect(editor.applyKiCadRefresh(newSource)).toBe(false);
    expect(useEditor.getState().document).toBe(original);
    expect(useEditor.getState().history).toHaveLength(0);
    expect(useEditor.getState().notice).toMatch(/conflict/);
  });

  it('restores recovery as dirty and unlinked to any manually saved path',()=>{
    const recovered=assembly();
    recovered.name='Work from interrupted session';
    useEditor.getState().restoreRecoveryDocument(recovered);
    const state=useEditor.getState();
    expect(state.projectPath).toBeNull();
    expect(state.document.name).toBe('Work from interrupted session');
    expect(isDocumentDirty(state)).toBe(true);
  });
  it('accepts explicitly resolved unplacement in a single Undo step',()=>{
    const initial=useEditor.getState().document;
    const positioned={...initial,
      placements:[{componentId:'component-uuid',
        anchorHole:{column:2,row:2},boardId:'board-primary' as const,
        rotationQuarterTurns:0 as const,side:'top' as const}],
      componentBoardAssignments:{'component-uuid':'board-primary'},
    };
    useEditor.getState().setDocument(positioned,'/saved/test.protocad');
    const previous=useEditor.getState().document;
    const changed=source();changed.components=[];
    expect(useEditor.getState().applyKiCadRefresh(changed,['component:component-uuid'])).toBe(true);
    expect(useEditor.getState().document.placements).toEqual([]);
    expect(useEditor.getState().document.componentBoardAssignments).toEqual({});
    expect(useEditor.getState().history).toHaveLength(1);
    useEditor.getState().undo();
    expect(useEditor.getState().document).toBe(previous);
    expect(useEditor.getState().document.placements).toHaveLength(1);
  });

  it('can restore a standalone assembly with no KiCad link',()=>{
    const recovered=createDocument();
    recovered.name='Standalone board';
    useEditor.getState().restoreRecoveryDocument(recovered);
    expect(useEditor.getState().document.kicad).toBeUndefined();
    expect(useEditor.getState().projectPath).toBeNull();
    expect(isDocumentDirty(useEditor.getState())).toBe(true);
  });

  it('keeps a mismatched wire flagged until an undoable acknowledgement',()=>{
    const project=assembly();
    project.wires=[{id:'warn-wire',diameterMm:0.8,
      start:{boardId:'board-primary',hole:{column:1,row:1},face:'top'},
      points:[[0,0,0],[2.54,0,0]],end:{kind:'open'}}];
    project.sourceMismatchWireIds=['warn-wire'];
    useEditor.getState().setDocument(project,'/saved/test.protocad');
    useEditor.getState().acknowledgeWireSourceMismatch('warn-wire');
    expect(useEditor.getState().document.sourceMismatchWireIds).toEqual([]);
    expect(useEditor.getState().history).toHaveLength(1);
    useEditor.getState().undo();
    expect(useEditor.getState().document.sourceMismatchWireIds).toEqual(['warn-wire']);
  });

});
