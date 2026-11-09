import {beforeEach,describe,expect,it} from 'vitest';
import {createDocument} from '../domain/document';
import {commandAvailable} from './command-availability';
import {useEditor} from './store';

describe('Pliers visibility and activation',()=>{
  beforeEach(()=>useEditor.getState().setDocument(createDocument()));

  it('is exposed in Wire mode even with an unfinished active wire',()=>{
    const ctx={history:0,future:0,selectedWireId:'wire-1',
      activeWireId:'wire-1',selectedComponentId:null,
      placedComponent:false,hasMissingFootprints:false,
      editorMode:'wire-edit' as const,dragging:false};
    expect(commandAvailable('cut-wire',ctx)).toBe(true);
    expect(commandAvailable('pencil-wire',ctx)).toBe(true);
    expect(commandAvailable('pencil-wire',{...ctx,editorMode:'idle' as const})).toBe(false);
    expect(commandAvailable('pencil-wire',{...ctx,dragging:true})).toBe(false);
    expect(commandAvailable('cut-wire',{...ctx,activeWireId:null})).toBe(true);
    expect(commandAvailable('cut-wire',{...ctx,editorMode:'idle' as const})).toBe(false);
    expect(commandAvailable('cut-wire',{...ctx,dragging:true})).toBe(false);
    expect(commandAvailable('cut-wire',{...ctx,editorMode:'component-move' as const})).toBe(false);
  });

  it('Pliers and Pencil are mutually exclusive with explicit tool exit',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({column:5,row:5});
    const before=useEditor.getState().document;
    useEditor.getState().toggleWireVertexMode();
    expect(useEditor.getState().wireVertexMode).toBe(true);
    expect(useEditor.getState().activeWireId).toBeNull();
    useEditor.getState().toggleWireCutMode();
    expect(useEditor.getState().wireCutMode).toBe(true);
    expect(useEditor.getState().wireVertexMode).toBe(false);
    useEditor.getState().cancelWireCut();
    expect(useEditor.getState().wireCutMode).toBe(false);
    expect(useEditor.getState().editSession?.kind).toBe('wire');
    useEditor.getState().toggleWireVertexMode();
    expect(useEditor.getState().wireVertexMode).toBe(true);
    useEditor.getState().cancelWireVertexMode();
    expect(useEditor.getState().wireVertexMode).toBe(false);
    expect(useEditor.getState().editSession?.kind).toBe('wire');
    expect(useEditor.getState().document).toBe(before);
  });
  it('switches from a live wire tip into cutting without changing the document',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({column:5,row:5});
    const before=useEditor.getState();
    expect(before.activeWireId).toBeTruthy();
    before.toggleWireCutMode();
    const cutting=useEditor.getState();
    expect(cutting.wireCutMode).toBe(true);
    expect(cutting.activeWireId).toBeNull();
    expect(cutting.document).toBe(before.document);
    expect(cutting.selectedWireId).toBe(before.selectedWireId);
    expect(cutting.history).toEqual(before.history);
    cutting.toggleWireCutMode();
    expect(useEditor.getState().wireCutMode).toBe(false);
    expect(useEditor.getState().document).toBe(before.document);
  });
});
